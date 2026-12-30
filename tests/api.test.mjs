import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {api} from '../worker/api.js'

import {sqlite,store,env} from '../scripts/local-data.mjs'

const url = 'https://ntube.example'
const foreign = 'https://other.invalid'
async function request(path, options = {}) {
  const {cookie, body, range, status = 200, origin = url, ip = '192.0.2.1', method = body ? 'POST' : 'GET'} = options
  const headers = new Headers({origin, 'cf-connecting-ip': ip})
  if (cookie) headers.set('cookie', cookie)
  if (range != null) headers.set('range', range)
  let payload = body
  if (body && !(body instanceof FormData)) {
    payload = JSON.stringify(body)
    headers.set('content-type', 'application/json')
  }
  const req = new Request(url + path, {method, headers, body: payload})
  if (body) req.headers.set('content-length', String((await req.clone().arrayBuffer()).byteLength))
  const res = await api(req, env)
  assert.equal(res.status, status, method + ' ' + path)
  if (status >= 400 && status !== 416) assert.ok((await res.clone().json()).error)
  return res
}
const json = async (path, opts) => (await request(path, opts)).json()
const raw = async (path, opts) => Buffer.from(await (await request(path, opts)).arrayBuffer())
const feed = cookie => json('/api/feed', {cookie})
const register = '/api/auth/register'
const login = '/api/auth/login'
const logout = '/api/auth/logout'
const deleteAccount = '/api/auth/delete'
const changePassword = '/api/auth/password'

function hostCookie(response, name) {
  const header = response.headers.getSetCookie().find(value => value.startsWith(name + '='))
  assert.ok(header, 'Missing ' + name)
  assert.match(header, /^[^=]+=[^;\s]+/)
  assert.match(header, /;\s*Path=\/(?:;|$)/i)
  assert.match(header, /;\s*Secure(?:;|$)/i)
  assert.match(header, /;\s*HttpOnly(?:;|$)/i)
  assert.doesNotMatch(header, /;\s*Domain=/i)
  if (name === '__Host-ntube_guest') assert.match(header, /;\s*SameSite=Lax(?:;|$)/i)
  return header.split(';')[0]
}
const sessionCookie = response => hostCookie(response, '__Host-ntube_session')
const guestCookie = response => hostCookie(response, '__Host-ntube_guest')

async function signIn(path, body, ip, expectedUser) {
  const response = await request(path, {body, ip, status: path === register ? 201 : 200})
  const cookie = sessionCookie(response)
  const data = await response.json()
  assert.ok(data.user.id)
  assert.deepEqual(data, {user: expectedUser ?? {id: data.user.id, name: body.username}})
  assert.deepEqual(await feed(cookie), {user: data.user, videos: []})
  return {cookie, user: data.user}
}

const empty = {user: null, videos: []}
const firstFeed = await request('/api/feed')
const guest = guestCookie(firstFeed)
assert.deepEqual(await firstFeed.json(), empty)
assert.deepEqual(await feed(guest), empty)
const credentials = {username: 'Я_7', password: 'pass1234'}
const second = {username: 'Editor_' + 'a'.repeat(23), password: 'z'.repeat(128)}
const invalid = [
  {username: 'ab'}, {username: 'Я'.repeat(31)}, {username: 'имя-фамилия'}, {username: 'a b'},
  {password: 'x'.repeat(7)}, {password: 'x'.repeat(129)}
]
for (const [i, fields] of invalid.entries()) {
  await request(register, {body: {...credentials, ...fields}, status: 400, ip: '192.0.2.' + (10 + i)})
}
for (const path of [register, login]) {
  await request(path, {body: credentials, origin: foreign, status: 403})
}
const signedUp = await signIn(register, credentials)
const {cookie: other, user: otherUser} = await signIn(register, second, '192.0.2.2')
const otherDevice = await signIn(login, second, '192.0.2.4')
assert.notEqual(otherDevice.cookie, other)
assert.notEqual(signedUp.user.id, otherUser.id)
await request(register, {body: {...credentials, username: 'я_7'}, status: 409, ip: '192.0.2.3'})
await request(login, {body: {...credentials, password: 'wrong-password'}, status: 401})
await request(login, {body: {...credentials, username: 'Никого'}, status: 401})
await request(logout, {body: {}, cookie: signedUp.cookie, origin: foreign, status: 403})
assert.deepEqual((await feed(signedUp.cookie)).user, signedUp.user)
const loggedOut = await request(logout, {body: {}, cookie: signedUp.cookie})
assert.match(loggedOut.headers.get('set-cookie'), /^__Host-ntube_session=;/)
assert.deepEqual(await feed(signedUp.cookie), empty)
assert.deepEqual((await feed(other)).user, otherUser)
const {cookie, user} = await signIn(login, credentials)
assert.deepEqual(user, signedUp.user)
assert.notEqual(cookie, signedUp.cookie)
assert.deepEqual(await feed(signedUp.cookie), empty)
const expiring = await signIn(register, {username: 'Зритель_8', password: 'guest-test-1'}, '192.0.2.7')
console.log('PASS registration boundaries, duplicate usernames, login, logout, session revocation and same-origin checks')

// Small binary fixtures exercise multipart validation and R2 ranges without client assets.
const file = Buffer.from(Array.from({length: 512}, (_, i) => i % 256))
file.writeUInt32BE(24)
file.write('ftypisom', 4)
file.writeUInt32BE(512, 12)
file.write('isommp42', 16)
file.writeUInt32BE(488, 24)
file.write('mdat', 28)
const poster = Buffer.concat([
  Buffer.from('ffd8ffe000104a46494600010100000100010000ffdb004300', 'hex'),
  Buffer.alloc(64, 1),
  Buffer.from('ffc0000b080001000101011100ffc400140001', 'hex'),
  Buffer.alloc(16), Buffer.from('ffc400141001', 'hex'), Buffer.alloc(16),
  Buffer.from('ffda0008010100003f003fffd9', 'hex')
])
const form = new FormData()
form.set('title', 'Тестовое видео')
form.set('duration', '3.2')
form.set('ownerId', otherUser.id)
form.set('channel', otherUser.name)
form.set('cover', new Blob([poster], {type: 'image/jpeg'}), 'poster.jpg')
form.set('file', new Blob([poster], {type: 'video/mp4'}), 'spoof.mp4')
await request('/api/videos', {cookie, body: form, status: 415})
form.set('file', new Blob([file], {type: 'video/mp4'}), 'movie.mp4')
await request('/api/videos', {body: form, status: 401})
await request('/api/videos', {cookie: signedUp.cookie, body: form, status: 401})
await request('/api/videos', {cookie, body: form, status: 403, origin: foreign})
const {id} = await json('/api/videos', {cookie, body: form, status: 201})
const publicFeed = await feed()
assert.equal(publicFeed.user, null)
assert.equal(publicFeed.videos.length, 1)
const video = publicFeed.videos[0]
assert.equal(video.ownerId, user.id)
assert.equal(video.channel, user.name)
assert.equal(video.id, id)
assert.equal(video.views, 0)
assert.deepEqual(await raw(video.cover), poster)
assert.deepEqual(await raw(video.src), file)
assert.deepEqual(await raw(video.src, {method: 'HEAD'}), Buffer.alloc(0))
for (const [range, start, stop] of [['bytes=2-10', 2, 11], ['bytes=-30', 482, 512], ['bytes=501-', 501, 512], ['bytes=511-999', 511, 512]]) {
  const res = await request(video.src, {range, status: 206})
  assert.equal(res.headers.get('content-range'), 'bytes ' + start + '-' + (stop - 1) + '/512')
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), file.subarray(start, stop))
}
for (const range of ['bytes=-0', 'bytes=6-1', 'bytes=999-', 'bytes=1-2,3-4', 'invalid']) {
  await request(video.src, {range, status: 416})
}
// Browsers request metadata, restart streams and seek without an explicit view.
for (const session of [undefined, guest, cookie, other, otherDevice.cookie]) {
  await request(video.src, {cookie: session, method: 'HEAD'})
  await raw(video.src, {cookie: session, range: 'bytes=0-1', status: 206})
  await raw(video.src, {cookie: session, range: 'bytes=0-', status: 206})
  await raw(video.src, {cookie: session})
  assert.equal((await feed(session)).videos[0].views, 0)
}
console.log('PASS authenticated uploads, public media, MP4, JPEG, ranges and metadata without view increments')

const viewPath = videoId => '/api/videos/' + videoId + '/view'
const recordView = (videoId, session) => json(viewPath(videoId), {cookie: session, body: {}})
const viewRows = videoId => sqlite.prepare('SELECT COUNT(*) AS n FROM video_views WHERE video_id=?').get(videoId).n
const guestRows = videoId => sqlite.prepare('SELECT COUNT(*) AS n FROM guest_views WHERE video_id=?').get(videoId).n
await request(viewPath(id), {cookie: guest, body: {}, origin: foreign, status: 403})
await request(viewPath(id), {cookie, body: {}, origin: foreign, status: 403})
await request(viewPath(crypto.randomUUID()), {cookie, body: {}, status: 404})
assert.equal((await feed()).videos[0].views, 0)
assert.equal(viewRows(id), 0)
assert.equal(guestRows(id), 0)

// The uploader counts once. Concurrent retries and multiple devices share the account's view.
const ownViews = await Promise.all(Array.from({length: 5}, () => recordView(id, cookie)))
for (const result of ownViews) assert.deepEqual(result, {views: 1})
assert.deepEqual(await recordView(id, cookie), {views: 1})
const sessions = [other, otherDevice.cookie, other, otherDevice.cookie]
const secondViews = await Promise.all(sessions.map(session => recordView(id, session)))
for (const result of secondViews) assert.deepEqual(result, {views: 2})
assert.deepEqual(await recordView(id, cookie), {views: 2})
assert.deepEqual(await recordView(id, otherDevice.cookie), {views: 2})
await raw(video.src, {cookie: other, range: 'bytes=0-', status: 206})
assert.equal((await feed()).videos[0].views, 2)
assert.equal(viewRows(id), 2)

const another = await json('/api/videos', {cookie, body: form, status: 201})
assert.deepEqual(await recordView(another.id, other), {views: 1})
assert.deepEqual(await recordView(another.id, otherDevice.cookie), {views: 1})
const counts = Object.fromEntries((await feed()).videos.map(v => [v.id, v.views]))
assert.deepEqual(counts, {[id]: 2, [another.id]: 1})
assert.equal(viewRows(another.id), 1)
await request('/api/videos/' + another.id, {method: 'DELETE', cookie})
await request(viewPath(another.id), {cookie, body: {}, status: 404})
assert.equal(viewRows(another.id), 0)
assert.equal(viewRows(id), 2)
console.log('PASS one view per account per video, concurrent retries, multiple sessions, authentication and deletion')

// Guest identity comes from the feed or, on a direct link, from the first view response.
const guestVideo = await json('/api/videos', {cookie, body: form, status: 201})
const guestPath = viewPath(guestVideo.id)
const retries = await Promise.all(Array.from({length: 4}, () => recordView(guestVideo.id, guest)))
for (const result of retries) assert.deepEqual(result, {views: 1})
const direct = await request(guestPath, {body: {}})
const secondGuest = guestCookie(direct)
assert.notEqual(secondGuest, guest)
assert.deepEqual(await direct.json(), {views: 2})
assert.deepEqual(await recordView(guestVideo.id, secondGuest), {views: 2})
assert.deepEqual(await recordView(guestVideo.id, guest), {views: 2})
assert.deepEqual(await recordView(id, guest), {views: 3})
assert.deepEqual(await recordView(id, guest), {views: 3})

// Invalid account sessions fall back to guest identity. Valid sessions always take precedence.
assert.equal(sqlite.prepare('UPDATE sessions SET expires_at=0 WHERE account_id=?').run(expiring.user.id).changes, 1)
const expired = await request(guestPath, {cookie: expiring.cookie, body: {}})
const expiredGuest = guestCookie(expired)
assert.deepEqual(await expired.json(), {views: 3})
assert.deepEqual(await recordView(guestVideo.id, expiring.cookie + '; ' + expiredGuest), {views: 3})
assert.deepEqual(await recordView(guestVideo.id, guest + '; ' + signedUp.cookie), {views: 3})
assert.equal(viewRows(guestVideo.id), 0)
assert.deepEqual(await recordView(guestVideo.id, guest + '; ' + cookie), {views: 4})
assert.deepEqual(await recordView(guestVideo.id, cookie + '; ' + secondGuest), {views: 4})
assert.deepEqual(await recordView(guestVideo.id, cookie), {views: 4})
assert.equal(viewRows(guestVideo.id), 1)
assert.equal(guestRows(guestVideo.id), 3)
assert.equal((await feed(guest)).videos.find(v => v.id === guestVideo.id).views, 4)
await request('/api/videos/' + guestVideo.id, {method: 'DELETE', cookie})
await request(guestPath, {cookie: guest, body: {}, status: 404})
assert.equal(guestRows(guestVideo.id), 0)
assert.equal(guestRows(id), 1)
console.log('PASS guest cookies, distinct browsers, expired sessions, account precedence and guest view cleanup')

const social = '/api/social/' + id
const like = {type: 'like', liked: true}
const dislike = {type: 'dislike', disliked: true}
const undoLike = {...like, liked: false}
const undoDislike = {...dislike, disliked: false}
const neutral = {likes: 0, dislikes: 0, liked: false, disliked: false, comments: []}
const liked = {...neutral, likes: 1, liked: true}
const disliked = {...neutral, dislikes: 1, disliked: true}
const comment = {type: 'comment', body: 'Круто!', ownerId: otherUser.id, author: otherUser.name}
await request('/api/social/static-video', {status: 404})
for (const session of [undefined, guest, signedUp.cookie, expiring.cookie + '; ' + expiredGuest]) {
  for (const body of [like, dislike, comment]) {
    await request(social, {body, cookie: session, status: 401})
  }
}
assert.deepEqual(await json(social, {cookie: guest}), neutral)
await request(social, {cookie, body: like})
assert.deepEqual(await json(social, {cookie, body: like}), liked)
assert.deepEqual(await json(social), {...neutral, likes: 1})
assert.equal((await json(social, {cookie: other, body: like})).likes, 2)
assert.deepEqual(await json(social, {cookie: other, body: undoLike}), {...neutral, likes: 1})
assert.deepEqual(await json(social, {cookie, body: dislike}), disliked)
assert.deepEqual(await json(social, {cookie, body: dislike}), disliked)
assert.deepEqual(await json(social, {cookie, body: undoLike}), disliked)
assert.deepEqual(await json(social, {cookie: guest}), {...neutral, dislikes: 1})
assert.deepEqual(await json(social, {cookie: other, body: dislike}), {...disliked, dislikes: 2})
assert.deepEqual(await json(social), {...neutral, dislikes: 2})
assert.deepEqual(await json(social, {cookie: other, body: undoDislike}), {...neutral, dislikes: 1})
assert.deepEqual(await json(social, {cookie, body: like}), liked)
assert.deepEqual(await json(social, {cookie, body: undoDislike}), liked)
assert.deepEqual(await json(social, {cookie: other, body: dislike}), {...disliked, likes: 1})
assert.deepEqual(await json(social, {cookie: otherDevice.cookie}), {...disliked, likes: 1})
assert.deepEqual(await json(social, {cookie: otherDevice.cookie, body: undoDislike}), {...neutral, likes: 1})
assert.deepEqual(await json(social, {cookie}), liked)
console.log('PASS members-only comments and reactions, exclusive likes and dislikes, public counts and private selection')
const {comments} = await json(social, {cookie, body: comment})
assert.equal(comments[0].ownerId, user.id)
assert.equal(comments[0].author, user.name)
assert.equal(comments[0].body, comment.body)
const del = {type: 'delete', id: comments[0].id}
await request(social, {cookie: other, body: del, status: 404})
assert.deepEqual((await json(social)).comments, comments)
assert.deepEqual((await json(social, {cookie, body: del})).comments, [])
for (let i = 0; i < 11; i++) {
  await request(social, {cookie: other, body: {type: 'comment', body: 'Комментарий ' + i}, status: i < 10 ? 200 : 429})
}
assert.equal((await json(social)).comments.length, 10)
await request('/api/videos/' + id, {method: 'DELETE', cookie: other, status: 404})
await request('/api/videos/' + id, {method: 'DELETE', cookie})
assert.equal(viewRows(id), 0)
assert.equal(guestRows(id), 0)
await request(video.cover, {status: 404})
await request(video.src, {status: 404})
await request(social, {status: 404})
assert.equal(store.size, 0)
assert.deepEqual(await feed(), empty)
console.log('PASS per-account likes, comments, comment limits, ownership, deletion and missing videos')

// Only the account selected by the server receives the owner role, including on an existing session.
const ownerCredentials = {username: 'Владелец_7', password: 'owner-test-1'}
const initialOwner = await signIn(register, ownerCredentials, '192.0.2.5')
env.NTUBE_OWNER_ID = initialOwner.user.id
const owner = {...initialOwner.user, role: 'owner'}
assert.deepEqual((await feed(initialOwner.cookie)).user, owner)
assert.deepEqual(await feed(), empty)
assert.deepEqual((await feed(cookie)).user, user)
await signIn(login, {...credentials, role: 'owner'}, '192.0.2.6', user)
const ownerLogin = await signIn(login, ownerCredentials, '192.0.2.5', owner)
await request(deleteAccount, {cookie: ownerLogin.cookie, body: {password: ownerCredentials.password}, status: 403})

const update = {password: ownerCredentials.password, newPassword: 'new-test-password'}
await request(changePassword, {body: update, status: 401})
await request(changePassword, {cookie: ownerLogin.cookie, body: update, origin: foreign, status: 403})
await request(changePassword, {cookie: ownerLogin.cookie, body: {...update, password: 'incorrect'}, status: 401})
assert.deepEqual((await feed(initialOwner.cookie)).user, owner)
const changed = await request(changePassword, {cookie: ownerLogin.cookie, body: update})
assert.deepEqual(await changed.json(), {user: owner})
const ownerCookie = sessionCookie(changed)
assert.deepEqual((await feed(ownerCookie)).user, owner)
for (const previous of [initialOwner.cookie, ownerLogin.cookie]) {
  assert.notEqual(ownerCookie, previous)
  assert.deepEqual(await feed(previous), empty)
}
await request(login, {body: ownerCredentials, status: 401})
await signIn(login, {...ownerCredentials, password: update.newPassword}, '192.0.2.5', owner)
assert.deepEqual((await feed(other)).user, otherUser)
console.log('PASS owner identity, protected account, password change and session rotation')

const studio = session => json('/api/studio', {cookie: session})
const channelPath = channelId => '/api/channels/' + channelId + '/subscription'
const subscribe = (channelId, session, subscribed = true) => json(channelPath(channelId), {cookie: session, body: {subscribed}})
const noContent = {subscribers: 0, videos: [], comments: []}
await request('/api/studio', {cookie: guest, status: 401})
await request('/api/studio', {cookie: signedUp.cookie, status: 401})
assert.deepEqual(await studio(cookie), noContent)
const follow = {subscribed: true}
await request(channelPath(user.id), {cookie: guest, body: follow, status: 401})
await request(channelPath(user.id), {cookie: other, body: follow, origin: foreign, status: 403})
await request(channelPath(user.id), {cookie, body: follow, status: 400})
await request(channelPath(owner.id), {cookie: ownerCookie, body: follow, status: 400})
await request(channelPath(user.id), {cookie: other, body: {subscribed: 'false'}, status: 400})
await request(channelPath(crypto.randomUUID()), {cookie: other, body: follow, status: 404})
assert.deepEqual(await studio(cookie), noContent)
const following = await Promise.all([other, otherDevice.cookie, other].map(session => subscribe(user.id, session)))
for (const state of following) assert.deepEqual(state, {subscribers: 1, subscribed: true})
assert.deepEqual(await subscribe(user.id, ownerCookie), {subscribers: 2, subscribed: true})
assert.deepEqual(await subscribe(otherUser.id, ownerCookie), {subscribers: 1, subscribed: true})
assert.deepEqual(await studio(cookie), {...noContent, subscribers: 2})
assert.deepEqual(await studio(other), {...noContent, subscribers: 1})
assert.deepEqual(await studio(ownerCookie), noContent)
const normalUpload = await json('/api/videos', {cookie, body: form, status: 201})
form.set('category', 'Shorts Музыка')
const shortUpload = await json('/api/videos', {cookie, body: form, status: 201})
form.delete('category')
const otherUpload = await json('/api/videos', {cookie: other, body: form, status: 201})
for (const session of [guest, cookie, otherDevice.cookie, ownerCookie]) {
  const {videos} = await feed(session)
  assert.equal(videos.length, 3)
  for (const row of videos) {
    assert.equal(row.subscribers, row.ownerId === user.id ? 2 : 1)
    assert.equal(row.subscribed, session === ownerCookie || (session === otherDevice.cookie && row.ownerId === user.id))
  }
}
assert.deepEqual(await subscribe(user.id, otherDevice.cookie, false), {subscribers: 1, subscribed: false})
assert.deepEqual(await subscribe(user.id, other, false), {subscribers: 1, subscribed: false})
assert.equal((await studio(cookie)).subscribers, 1)
assert.equal((await studio(other)).subscribers, 1)
console.log('PASS persistent, idempotent subscriptions, self-subscription protection and independent channels')

const editPath = videoId => '/api/videos/' + videoId + '/edit'
const metadata = {title: 'Новый заголовок', description: 'Обновлённое описание', category: 'Спорт'}
const normalEdit = editPath(normalUpload.id)
await request(normalEdit, {cookie: guest, body: metadata, status: 401})
await request(normalEdit, {cookie, body: metadata, origin: foreign, status: 403})
await request(normalEdit, {cookie: other, body: metadata, status: 404})
await request(normalEdit, {cookie: ownerCookie, body: metadata, status: 404})
await request(editPath(crypto.randomUUID()), {cookie, body: metadata, status: 404})
for (const fields of [{title: ' '}, {title: 'a'.repeat(121)}, {description: 'x'.repeat(5001)}, {category: 'x'.repeat(65)}, {category: 'Shorts Музыка'}]) {
  await request(normalEdit, {cookie, body: {...metadata, ...fields}, status: 400})
}
const before = (await feed()).videos.find(v => v.id === normalUpload.id)
assert.equal(before.title, form.get('title'))
assert.deepEqual(await json(normalEdit, {cookie, body: {...metadata, ownerId: otherUser.id, duration: 999}}), {ok: true})
assert.deepEqual((await feed()).videos.find(v => v.id === normalUpload.id), {...before, ...metadata})
assert.deepEqual(await json(editPath(shortUpload.id), {cookie, body: metadata}), {ok: true})
assert.equal((await feed()).videos.find(v => v.id === shortUpload.id).category, 'Shorts Спорт')
console.log('PASS uploader-only metadata editing, limits, immutable ownership, duration and Shorts format')

const normalThread = '/api/social/' + normalUpload.id
const shortThread = '/api/social/' + shortUpload.id
const otherThread = '/api/social/' + otherUpload.id
await recordView(normalUpload.id, guest)
await recordView(normalUpload.id, other)
await request(normalThread, {cookie: other, body: like})
await request(normalThread, {cookie: ownerCookie, body: dislike})
const firstComment = (await json(normalThread, {cookie: other, body: comment})).comments[0]
const secondComment = (await json(shortThread, {cookie: other, body: comment})).comments[0]
await request(otherThread, {cookie, body: comment})
const ownVideos = (await feed(cookie)).videos.filter(v => v.ownerId === user.id)
const summary = await studio(cookie)
assert.equal(summary.subscribers, 1)
assert.deepEqual(summary.videos, ownVideos.map(v => ({
  ...v, likes: v.id === normalUpload.id ? 1 : 0, dislikes: v.id === normalUpload.id ? 1 : 0, comments: 1
})))
assert.equal(summary.videos.find(v => v.id === normalUpload.id).views, 2)
assert.deepEqual(summary.comments, [{...secondComment, videoId: shortUpload.id}, {...firstComment, videoId: normalUpload.id}])
assert.deepEqual((await studio(other)).comments.map(c => c.videoId), [otherUpload.id])
assert.deepEqual(await studio(ownerCookie), noContent)
const moderate = {type: 'delete', id: firstComment.id}
await request(shortThread, {cookie, body: moderate, status: 404})
await request(normalThread, {cookie, body: moderate})
assert.equal((await studio(cookie)).comments.length, 1)
assert.equal((await studio(cookie)).videos.find(v => v.id === normalUpload.id).comments, 0)
await request(shortThread, {cookie: other, body: {type: 'delete', id: secondComment.id}})
assert.deepEqual((await studio(cookie)).comments, [])

// Historical comments make the result limit independent of live posting quotas.
const seedComment = sqlite.prepare('INSERT INTO comments (id,video_id,owner_id,author,body,created) VALUES (?,?,?,?,?,?)')
for (let i = 0; i < 101; i++) {
  seedComment.run(crypto.randomUUID(), normalUpload.id, otherUser.id, otherUser.name, 'Архив ' + i, i)
}
const archive = await studio(cookie)
assert.equal(archive.comments.length, 100)
assert.equal(archive.comments[0].body, 'Архив 100')
assert.equal(archive.comments.at(-1).body, 'Архив 1')
assert.equal(archive.videos.find(v => v.id === normalUpload.id).comments, 101)
sqlite.prepare("UPDATE videos SET state='pending' WHERE id=?").run(normalUpload.id)
const readyOnly = await studio(cookie)
assert.deepEqual(readyOnly.videos.map(v => v.id), [shortUpload.id])
assert.deepEqual(readyOnly.comments, [])
await request(normalEdit, {cookie, body: metadata, status: 404})
sqlite.prepare("UPDATE videos SET state='ready' WHERE id=?").run(normalUpload.id)
for (const videoId of [normalUpload.id, shortUpload.id]) await request('/api/videos/' + videoId, {method: 'DELETE', cookie})
await request('/api/videos/' + otherUpload.id, {method: 'DELETE', cookie: other})
assert.deepEqual(await studio(cookie), {...noContent, subscribers: 1})
assert.deepEqual(await subscribe(user.id, ownerCookie, false), {subscribers: 0, subscribed: false})
assert.deepEqual(await subscribe(otherUser.id, ownerCookie, false), {subscribers: 0, subscribed: false})
console.log('PASS private studio, aggregate statistics, ready-only videos, comment moderation and recent comment limit')

const moderated = await json('/api/videos', {cookie, body: form, status: 201})
const moderatedThread = '/api/social/' + moderated.id
const moderatedVideo = '/api/videos/' + moderated.id
const post = await json(moderatedThread, {cookie, body: comment})
const removeComment = {type: 'delete', id: post.comments[0].id}
await request(moderatedThread, {cookie: other, body: {...removeComment, role: 'owner'}, status: 404})
await request(moderatedVideo, {cookie: other, method: 'DELETE', status: 404})
await request(moderatedThread, {cookie: ownerLogin.cookie, body: removeComment, status: 401})
assert.deepEqual((await json(moderatedThread)).comments, post.comments)
await request(moderatedThread, {cookie: ownerCookie, body: removeComment})
assert.deepEqual((await json(moderatedThread)).comments, [])
await request(moderatedVideo, {cookie: ownerCookie, method: 'DELETE'})
await request(moderatedThread, {status: 404})
assert.equal(store.size, 0)
assert.deepEqual(await feed(), empty)
delete env.NTUBE_OWNER_ID
assert.deepEqual((await feed(ownerCookie)).user, initialOwner.user)
console.log('PASS owner moderation of another user’s comment and video, non-owner isolation and role removal')

for (let i = 0; i < 11; i++) {
  await request('/api/videos', {cookie, body: form, status: i < 10 ? 201 : 429})
}
const webm = readFileSync(new URL('tiny.webm', import.meta.url))
form.set('file', new Blob([webm], {type: 'video/webm'}), 'movie.webm')
const created = await json('/api/videos', {cookie: other, body: form, status: 201})
assert.deepEqual(await raw('/api/media/' + created.id + '.webm'), webm)
await request('/api/media/' + created.id + '.mp4', {status: 404})
form.set('cover', new Blob([webm], {type: 'image/jpeg'}), 'bad.jpg')
await request('/api/videos', {cookie: other, body: form, status: 415})
console.log('PASS upload quotas, WebM and invalid JPEG rejection')

// Keep the first account's uploads while deleting the other account and all of its sessions.
const removal = {password: second.password}
await request(deleteAccount, {body: removal, status: 401})
await request(deleteAccount, {cookie: other, body: removal, status: 409})
await request('/api/videos/' + created.id, {method: 'DELETE', cookie: other})
await request(deleteAccount, {cookie: other, body: {password: credentials.password}, status: 401})
await request(deleteAccount, {cookie: other, body: removal, origin: foreign, status: 403})
assert.deepEqual((await feed(other)).user, otherUser)
const remaining = (await feed()).videos
assert.equal(remaining.length, 10)
const thread = '/api/social/' + remaining[0].id
await subscribe(user.id, other)
await subscribe(otherUser.id, cookie)
assert.equal((await studio(cookie)).subscribers, 1)
assert.equal((await studio(other)).subscribers, 1)
await request(thread, {cookie: other, body: like})
await request(thread, {cookie: other, body: comment})
const deleted = await request(deleteAccount, {cookie: other, body: {...removal, username: user.name}})
assert.match(deleted.headers.get('set-cookie'), /^__Host-ntube_session=;/)
for (const token of [other, otherDevice.cookie]) {
  assert.equal((await feed(token)).user, null)
  await request(thread, {cookie: token, body: like, status: 401})
}
await request(login, {body: second, status: 401})
assert.equal((await studio(cookie)).subscribers, 0)
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM subscriptions').get().n, 0)
await request(channelPath(otherUser.id), {cookie, body: follow, status: 404})
assert.deepEqual(await json(thread), neutral)
assert.deepEqual(await feed(cookie), {user, videos: remaining})
console.log('PASS password-confirmed account deletion, upload protection, session revocation and account isolation')
sqlite.close()
