const MiB = 1024 * 1024
const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const mediaPath = new RegExp('^/api/media/(' + uuid + ')[.](jpg|mp4|webm)$')
const videoPath = new RegExp('^/api/videos/(' + uuid + ')$')
const viewPath = new RegExp('^/api/videos/(' + uuid + ')/view$')
const editPath = new RegExp('^/api/videos/(' + uuid + ')/edit$')
const subscriptionPath = new RegExp('^/api/channels/(' + uuid + ')/subscription$')
const socialPath = /^\/api\/social\/([a-zA-Z0-9_-]{1,100})$/
const uploaded = new RegExp('^' + uuid + '$')

class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}
function check(condition, message = 'Проверьте данные запроса.', status = 400) {
  if (!condition) throw new ApiError(status, message)
}
function found(value) {
  check(value, 'Материал не найден.', 404)
}
function json(value, status = 200) {
  return Response.json(value, {status, headers: {'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff'}})
}
function field(value, max, fallback = '') {
  if (value == null || value === '') return fallback
  check(typeof value === 'string')
  const s = value.trim().replace(/[\x00-\x08\x0B-\x1F\x7F\u202A-\u202E\u2066-\u2069]/g, '')
  check(s.length <= max, 'Слишком длинный текст.')
  return s || fallback
}

const cookieName = '__Host-ntube_session'
const guestCookie = '__Host-ntube_guest'
const lifetime = 30 * 24 * 3600
const encoder = new TextEncoder()
const hex = bytes => Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('')
const random = size => hex(crypto.getRandomValues(new Uint8Array(size)))
const digest = async text => hex(await crypto.subtle.digest('SHA-256', encoder.encode(text)))

async function passwordHash(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits'])
  const params = {name: 'PBKDF2', salt: encoder.encode(salt), iterations, hash: 'SHA-512'}
  return hex(await crypto.subtle.deriveBits(params, key, 256))
}
function equalHash(a, b) {
  const x = encoder.encode(a), y = encoder.encode(b)
  if (x.length !== y.length) return false
  if (crypto.subtle.timingSafeEqual) return crypto.subtle.timingSafeEqual(x, y)
  let diff = 0
  for(let i=0; i<x.length; i++) diff |= x[i] ^ y[i]
  return diff === 0
}
function readToken(request, name) {
  const field = (request.headers.get('Cookie') || '').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))
  const token = field?.slice(name.length + 1)
  return /^[a-f0-9]{64}$/.test(token || '') ? token : null
}
function sessionResponse(user, token, status=200) {
  const response = json({user},status)
  response.headers.set('Set-Cookie', cookieName + '=' + (token || '') +
    '; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=' + (token ? lifetime : 0))
  return response
}
// The deployment owner configures the immutable account ID. Never derive privileges from a username or request body.
function withRole(user, env) {
  return user && user.id===env.NTUBE_OWNER_ID ? {...user,role:'owner'} : user
}
async function account(request, env, required) {
  const db=env.DB
  const token = readToken(request, cookieName)
  const user = token ? await db.prepare(`
    SELECT c.account_id AS id, c.username AS name FROM sessions s
    JOIN credentials c ON s.account_id = c.account_id
    WHERE s.digest = ? AND s.expires_at > ?
  `).bind(await digest(token), Date.now()).first() : null
  check(!required || user, 'Войдите в аккаунт Ntube, чтобы продолжить.', 401)
  return withRole(user,env) || null
}
async function limit(db, scope, limit, now) {
  const key = await digest(scope)
  const row = await db.prepare(`
    INSERT INTO auth_limits(key, attempts, expires_at) VALUES (?,1,?)
    ON CONFLICT(key) DO UPDATE SET
       attempts = CASE WHEN expires_at<=? THEN 1 ELSE attempts+1 END,
       expires_at = CASE WHEN expires_at<=? THEN excluded.expires_at ELSE expires_at END
    RETURNING attempts
  `).bind(key, now + 600000, now, now).first()
  check(row && row.attempts <= limit,'Слишком много попыток. Попробуйте через 10 минут.',429)
}
async function auth(request, env, op) {
  const db=env.DB
  const prev = readToken(request, cookieName)
  if (op === 'logout') {
    if(prev) await db.prepare('DELETE FROM sessions WHERE digest=?').bind(await digest(prev)).run()
    return sessionResponse(null,null)
  }
  bodySize(request, 'application/json', 4096)
  const form = await request.json().catch(()=>null)
  check(form && typeof form.password==='string','Укажите пароль.')
  const now=Date.now(), ip=request.headers.get('CF-Connecting-IP')
  const deleting=op==='delete'
  const changing=op==='password'
  const self=deleting || changing ? await account(request,env,true) : null
  const name=self?self.name:field(form.username,30).normalize('NFC')
  check(/^[A-Za-zА-Яа-яЁё0-9_]{3,30}$/u.test(name),'Используйте от 3 до 30 символов. Подойдут русские и латинские буквы, цифры и знак подчёркивания.')
  check(form.password.length>=8 && form.password.length<=128 && form.password.trim().length,'Пароль должен содержать от 8 до 128 символов.')
  const key=name.toLowerCase(), signup=op==='register'
  if(ip) await limit(db,'ip/'+ip+'/'+(signup?'register':'login'),signup?12:50,now)
  await limit(db,'name/'+key+'/'+(signup?'register':'login'),12,now)
  const row=await db.prepare('SELECT * FROM credentials WHERE normalized=?').bind(key).first()
  check(!(signup && row),'Это имя уже занято. Выберите другое.',409)
  // Workers Web Crypto supports at most 100,000 PBKDF2 iterations.
  const salt=row?.salt || random(24), iterations=row?.iterations || 100000
  const hash=await passwordHash(form.password,salt,iterations)
  const id=row?.account_id || crypto.randomUUID()
  if (!signup) {
    check(row && equalHash(hash,row.password_hash),'Неверное имя пользователя или пароль.',401)
  }
  if(self)check(self.id===id,'Аккаунт не найден.',404)
  if(deleting){
    check(self.role!=='owner','Аккаунт владельца защищён от удаления.',403)
    const hasVideos=await db.prepare('SELECT 1 FROM videos WHERE owner_id=? LIMIT 1').bind(id).first()
    check(!hasVideos,'Сначала удалите свои видео в разделе «Ваши видео».',409)
    await db.batch(['comments','likes'].map(table=>db.prepare('DELETE FROM '+table+' WHERE owner_id=?').bind(id)).concat([
      db.prepare('DELETE FROM sessions WHERE account_id=?').bind(id),
      db.prepare('DELETE FROM credentials WHERE account_id=?').bind(id),
      db.prepare('DELETE FROM accounts WHERE id=?').bind(id)
    ]))
    return sessionResponse(null,null)
  }
  const token=random(32), statements=[]
  let nextHash
  if(changing){
    const password=form.newPassword
    check(typeof password==='string' && password.length>=8 && password.length<=128 && password.trim().length,'Новый пароль должен содержать от 8 до 128 символов.')
    check(password!==form.password,'Новый пароль должен отличаться от текущего.')
    const nextSalt=random(24)
    nextHash=await passwordHash(password,nextSalt,iterations)
    statements.push(
      db.prepare('UPDATE credentials SET salt=?, password_hash=? WHERE account_id=? AND password_hash=?').bind(nextSalt,nextHash,id,hash),
      db.prepare('DELETE FROM sessions WHERE account_id=? AND EXISTS (SELECT 1 FROM credentials WHERE account_id=? AND password_hash=?)').bind(id,id,nextHash)
    )
  }
  if (signup) {
    statements.push(db.prepare('INSERT INTO accounts(id, principal) VALUES (?,?)').bind(id, 'ntube:'+id),
       db.prepare('INSERT INTO credentials(account_id,username,normalized,salt,password_hash,iterations,registered_at) VALUES (?,?,?,?,?,?,?)')
        .bind(id,name,key,salt,hash,iterations,now))
  }
  if(prev && !changing) statements.push(db.prepare('DELETE FROM sessions WHERE digest=?').bind(await digest(prev)))
  statements.push(
    db.prepare('DELETE FROM sessions WHERE expires_at<=?').bind(now),
    db.prepare('DELETE FROM auth_limits WHERE expires_at<=?').bind(now),
    db.prepare('INSERT INTO sessions(digest,account_id,expires_at) SELECT ?,account_id,? FROM credentials WHERE account_id=? AND password_hash=?')
       .bind(await digest(token),now+lifetime*1000,id,changing?nextHash:hash)
  )
  try { await db.batch(statements) }
  catch(e) {
    if(signup && /UNIQUE constraint failed: credentials.normalized/i.test(e.message))throw new ApiError(409,'Это имя уже занято.')
    throw e
  }
  if(changing){
    const fresh=await db.prepare('SELECT 1 FROM sessions WHERE digest=?').bind(await digest(token)).first()
    check(fresh,'Пароль был изменён в другом окне. Войдите заново.',409)
  }
  return sessionResponse(withRole({id,name:row?.username||name},env),token,signup?201:200)
}


const viewCount = `(SELECT COUNT(*) FROM video_views WHERE video_id = videos.id)
                 + (SELECT COUNT(*) FROM guest_views WHERE video_id = videos.id)`

const videoFields = `id, owner_id AS ownerId, title, channel, description, category, duration, format, created,
    ${viewCount} AS views,
    (SELECT COUNT(*) FROM subscriptions WHERE channel_id=videos.owner_id) AS subscribers,
    EXISTS(SELECT 1 FROM subscriptions WHERE channel_id=videos.owner_id AND subscriber_id=?) AS subscribed`

function publicVideo({format, subscribed, ...row}) {
  return {
    ...row, subscribed: Boolean(subscribed), avatar: null,
    src: '/api/media/' + row.id + '.' + format, cover: '/api/media/' + row.id + '.jpg'
  }
}

async function feed(db, user) {
  const {results} = await db.prepare(
    `SELECT ${videoFields} FROM videos WHERE state='ready' ORDER BY created DESC, rowid DESC LIMIT 200`
  ).bind(user?.id || '').all()
  return json({user, videos: results.map(publicVideo)})
}

async function subscription(request, db, user, channelId) {
  bodySize(request, 'application/json', 1024)
  const data = await request.json().catch(() => null)
  check(typeof data?.subscribed === 'boolean')
  check(channelId !== user.id, 'Нельзя подписаться на свой канал.')
  const change = data.subscribed
    ? 'INSERT INTO subscriptions(subscriber_id, channel_id) SELECT ?, id FROM accounts WHERE id=? ON CONFLICT DO NOTHING'
    : 'DELETE FROM subscriptions WHERE subscriber_id=? AND channel_id=?'
  const [, state] = await db.batch([
    db.prepare(change).bind(user.id, channelId),
    db.prepare(`SELECT
      (SELECT COUNT(*) FROM subscriptions WHERE channel_id=accounts.id) AS subscribers,
      EXISTS(SELECT 1 FROM subscriptions WHERE channel_id=accounts.id AND subscriber_id=?) AS subscribed
      FROM accounts WHERE id=?`).bind(user.id, channelId)
  ])
  const row = state.results[0]
  found(row)
  return json({subscribers: row.subscribers, subscribed: Boolean(row.subscribed)})
}

async function studio(db, user) {
  const [channel, videos, comments] = await db.batch([
    db.prepare('SELECT COUNT(*) AS subscribers FROM subscriptions WHERE channel_id=?').bind(user.id),
    db.prepare(`SELECT ${videoFields},
        (SELECT COUNT(*) FROM likes WHERE video_id=videos.id AND disliked=0) AS likes,
        (SELECT COUNT(*) FROM likes WHERE video_id=videos.id AND disliked=1) AS dislikes,
        (SELECT COUNT(*) FROM comments WHERE video_id=videos.id) AS comments
      FROM videos WHERE owner_id=? AND state='ready' ORDER BY created DESC, rowid DESC`).bind(user.id, user.id),
    db.prepare(`SELECT c.id, c.author, c.body, c.created, c.owner_id AS ownerId, c.video_id AS videoId
      FROM comments c JOIN videos v ON v.id=c.video_id
      WHERE v.owner_id=? AND v.state='ready'
      ORDER BY c.created DESC, c.rowid DESC LIMIT 100`).bind(user.id)
  ])
  return json({subscribers: channel.results[0].subscribers, videos: videos.results.map(publicVideo), comments: comments.results})
}

function bodySize(request, type, limit) {
  check(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() === type, 'Неверный формат запроса.', 415)
  const length = Number(request.headers.get('content-length'))
  check(Number.isSafeInteger(length) && length > 0, 'Не удалось определить размер запроса.', 411)
  check(length <= limit, 'Слишком большой объём данных.', 413)
}

async function validateFiles(file, cover) {
  check(file instanceof Blob && file.size > 32 && file.size < 50 * MiB, 'Выберите видео размером меньше 50 МБ.')
  check(cover instanceof Blob && cover.size > 32 && cover.size <= 2 * MiB && cover.type === 'image/jpeg', 'Нужна обложка JPEG до 2 МБ.')
  const [start, image, end] = await Promise.all([
    file.slice(0, 256).arrayBuffer(), cover.slice(0, 3).arrayBuffer(), cover.slice(cover.size-2,cover.size).arrayBuffer()
  ])
  const bytes = new Uint8Array(start)
  const text = String.fromCharCode(...bytes)
  const mp4 = file.type === 'video/mp4' && text.slice(4, 8) === 'ftyp' &&
    new DataView(start).getUint32(0) >= 16 && new DataView(start).getUint32(0) <= file.size
  const webm = file.type === 'video/webm' && text.startsWith('\x1a\x45\xdf\xa3') && text.includes('webm')
  check(mp4 || webm, 'Загрузите видео в формате MP4 или WebM.', 415)
  const jpeg = new Uint8Array(image)
  check(jpeg[0] === 255 && jpeg[1] === 216 && jpeg[2] === 255 && new DataView(end).getUint16(0) === 0xffd9, 'Неверная обложка JPEG.', 415)
  return mp4 ? 'mp4' : 'webm'
}

const mediaKey = (id, isCover) => 'ntube/' + id + (isCover ? '/cover' : '/video')
const mediaKeys = id => [mediaKey(id, true), mediaKey(id, false)]

function videoMetadata(input) {
  const title = field(input.title, 120)
  check(title, 'Укажите название видео.')
  return {title, description: field(input.description, 5000), category: field(input.category, 64, 'Другое')}
}

async function editVideo(request, db, user, id) {
  bodySize(request, 'application/json', 32768)
  const data = await request.json().catch(() => null)
  check(data && typeof data === 'object')
  const {title, description, category} = videoMetadata(data)
  check(!category.startsWith('Shorts '), 'Укажите категорию без префикса Shorts.')
  const row = await db.prepare("SELECT category FROM videos WHERE id=? AND owner_id=? AND state='ready'").bind(id, user.id).first()
  found(row)
  const storedCategory = row.category.startsWith('Shorts ') ? field('Shorts ' + category, 64) : category
  const updated = await db.prepare(`UPDATE videos SET title=?, description=?, category=?
    WHERE id=? AND owner_id=? AND state='ready'`).bind(title, description, storedCategory, id, user.id).run()
  found(updated.meta.changes)
  return json({ok: true})
}

async function upload(request, {DB: db, BUCKET: bucket}, user) {
  bodySize(request, 'multipart/form-data', 52 * MiB + 16384)
  const form = await request.formData().catch(() => null)
  check(form, 'Ошибка чтения формы.')
  const {title, description, category} = videoMetadata({
    title: form.get('title'), description: form.get('description'), category: form.get('category')
  })
  const channel = user.name
  const duration = Number(form.get('duration'))
  check(Number.isFinite(duration) && duration > 0 && duration <= 86400, 'Укажите длительность видео.')
  const file = form.get('file'), cover = form.get('cover')
  const format = await validateFiles(file, cover)
  const id = crypto.randomUUID(), now = Date.now()
  // The quota check and reservation form one SQL statement, including simultaneous submissions.
  const reservation = await db.prepare(`
    INSERT INTO videos (id, owner_id, title, channel, description, category, duration, format, file_size, cover_size, created)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
    WHERE (SELECT COUNT(*) FROM videos WHERE owner_id=? AND (state!='pending' OR created>?)) < 10
  `).bind(id, user.id, title, channel, description, category, duration, format, file.size, cover.size, now, user.id, now - 3600000).run()
  check(reservation.meta.changes, 'Лимит в 10 видео исчерпан. Удалите одно из своих видео.', 429)
  let step = 'cover'
  try {
    await bucket.put(mediaKey(id, true), await cover.arrayBuffer(), {httpMetadata: {contentType: 'image/jpeg'}})
    step = 'video'
    await bucket.put(mediaKey(id, false), file.stream(), {httpMetadata: {contentType: 'video/' + format}})
    step = 'publish'
    await db.prepare("UPDATE videos SET state='ready' WHERE id=?").bind(id).run()
  } catch (error) {
    console.error('Ntube media',step,String(error?.message||error?.name).slice(0,200))
    await bucket?.delete(mediaKeys(id)).catch(() => {})
    await db.prepare('DELETE FROM videos WHERE id=?').bind(id).run().catch(() => {})
    const messages={cover:'Не удалось сохранить обложку.',video:'Не удалось сохранить видео в хранилище.',publish:'Не удалось опубликовать видео.'}
    throw new ApiError(503,messages[step])
  }
  return json({id}, 201)
}

async function removeVideo({DB: db, BUCKET: bucket}, user, id) {
  const claim = await db.prepare("UPDATE videos SET state='deleting' WHERE id=? AND (owner_id=? OR ?=1) AND state IN ('ready','deleting')").bind(id, user.id,Number(user.role==='owner')).run()
  found(claim.meta.changes)
  await bucket.delete(mediaKeys(id))
  await db.batch([
    db.prepare('DELETE FROM comments WHERE video_id=?').bind(id),
    db.prepare('DELETE FROM likes WHERE video_id=?').bind(id),
    db.prepare('DELETE FROM videos WHERE id=? AND (owner_id=? OR ?=1)').bind(id,user.id,Number(user.role==='owner'))
  ])
  return json({ok: true})
}

// HTTP byte ranges are inclusive. R2 expects offset and length.
function rangeFor(header, size) {
  if (!header) return {offset: 0, length: size}
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim())
  if (!match || (!match[1] && !match[2])) return null
  const offset = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  if (offset > end || offset >= size) return null
  return {offset, length: end - offset + 1}
}

async function media(request, {DB: db, BUCKET: bucket}, id, ext) {
  const row = await db.prepare("SELECT file_size, cover_size, format FROM videos WHERE id=? AND state='ready'").bind(id).first()
  const cover = ext === 'jpg'
  found(row && (cover || ext === row.format))
  const size = cover ? row.cover_size : row.file_size
  const range = request.headers.get('Range')
  const target = rangeFor(range, size)
  if (!target) return new Response(null, {status: 416, headers: {'Content-Range': 'bytes */' + size, 'Accept-Ranges': 'bytes'}})
  const {offset, length} = target
  const headers = {
    'Accept-Ranges': 'bytes',
    'Content-Type': cover ? 'image/jpeg' : 'video/' + ext,
    'Content-Length': String(length),
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=60'
  }
  if (range) headers['Content-Range'] = 'bytes ' + offset + '-' + (offset + length - 1) + '/' + size
  const response = {status: range ? 206 : 200, headers}
  if (request.method === 'HEAD') return new Response(null, response)
  const obj = await bucket.get(mediaKey(id, cover), range ? {range: target} : {})
  found(obj)
  return new Response(obj.body, response)
}

// A guest token has no account permissions. Derive a separate key per video
// so the database does not store a guest's cross-video viewing history.
async function recordView(db, user, id, guestToken) {
  const target = user ? 'video_views(video_id, account_id)' : 'guest_views(video_id, guest_hash)'
  const viewer = user ? user.id : await digest(id + ':' + guestToken)
  const [, counts] = await db.batch([
    db.prepare(`INSERT INTO ${target}
      SELECT id, ? FROM videos WHERE id=? AND state='ready'
      ON CONFLICT DO NOTHING`).bind(viewer, id),
    db.prepare(`SELECT ${viewCount} AS views
      FROM videos WHERE id=? AND state='ready'`).bind(id)
  ])
  found(counts.results[0])
  return json({views: counts.results[0].views})
}

async function social(request, db, user, id) {
  found(uploaded.test(id) && await db.prepare("SELECT id FROM videos WHERE id=? AND state='ready'").bind(id).first())
  if (request.method === 'POST') {
    bodySize(request, 'application/json', 16384)
    const data = await request.json().catch(() => null)
    check(data && typeof data === 'object')
    if (data.type === 'like' || data.type === 'dislike') {
      const dislike = data.type === 'dislike'
      const active = dislike ? data.disliked : data.liked
      check(typeof active === 'boolean')
      const sql = active
        ? `INSERT INTO likes(video_id, owner_id, disliked) VALUES (?, ?, ?)
           ON CONFLICT(video_id, owner_id) DO UPDATE SET disliked=excluded.disliked`
        : 'DELETE FROM likes WHERE video_id=? AND owner_id=? AND disliked=?'
      await db.prepare(sql).bind(id, user.id, Number(dislike)).run()
    } else if (data.type === 'comment') {
      const author = user.name
      const body = field(data.body, 2000)
      check(body, 'Введите комментарий.')
      const now = Date.now()
      const result = await db.prepare(`
        INSERT INTO comments (id,video_id,owner_id,author,body,created)
        SELECT ?,?,?,?,?,?
        WHERE (SELECT COUNT(*) FROM comments WHERE owner_id=? AND created>?) < 100
          AND (SELECT COUNT(*) FROM comments WHERE owner_id=? AND created>?) < 10
      `).bind(crypto.randomUUID(), id, user.id, author, body, now, user.id, now - 86400000, user.id, now - 60000).run()
      check(result.meta.changes, 'Слишком много комментариев. Попробуйте позже.', 429)
    } else if (data.type === 'delete') {
      check(typeof data.id === 'string' && uploaded.test(data.id))
      const result = await db.prepare(`DELETE FROM comments WHERE id=? AND video_id=? AND
        (owner_id=? OR ?=1 OR EXISTS(SELECT 1 FROM videos WHERE id=comments.video_id AND owner_id=?))`)
        .bind(data.id, id, user.id, Number(user.role === 'owner'), user.id).run()
      found(result.meta.changes)
    } else check(false, 'Неизвестное действие.')
  }
  const [commentRows, counts] = await db.batch([
    db.prepare('SELECT id, author, body, created, owner_id AS ownerId FROM comments WHERE video_id=? ORDER BY created DESC, rowid DESC LIMIT 100').bind(id),
    db.prepare(`SELECT COUNT(CASE WHEN disliked=0 THEN 1 END) AS likes,
      COUNT(CASE WHEN disliked=1 THEN 1 END) AS dislikes,
      MAX(CASE WHEN owner_id=? THEN disliked END) AS reaction FROM likes WHERE video_id=?`).bind(user?.id || '', id)
  ])
  const {likes, dislikes, reaction} = counts.results[0]
  return json({comments: commentRows.results, likes, dislikes, liked: reaction === 0, disliked: reaction === 1})
}

export async function api(request, env) {
  try {
    const {pathname, origin} = new URL(request.url)
    const method = request.method
    const write = method === 'POST' || method === 'DELETE'
    if (write) {
      check(request.headers.get('origin') === origin && (!request.headers.has('sec-fetch-site') || request.headers.get('sec-fetch-site') === 'same-origin'), 'Действие разрешено только на этом сайте.', 403)
    }
    const asset = mediaPath.exec(pathname)
    if (asset && (method === 'GET' || method === 'HEAD')) return await media(request, env, asset[1], asset[2])
    const action = /^\/api\/auth\/(register|login|logout|delete|password)$/.exec(pathname)
    if (action && method === 'POST') return await auth(request,env,action[1])
    const view = method === 'POST' && viewPath.exec(pathname)
    const ownStudio = pathname === '/api/studio' && method === 'GET'
    const user = await account(request, env, ownStudio || (write && !view))
    if (ownStudio) return await studio(env.DB, user)
    const channel = method === 'POST' && subscriptionPath.exec(pathname)
    if (channel) return await subscription(request, env.DB, user, channel[1])
    const edit = method === 'POST' && editPath.exec(pathname)
    if (edit) return await editVideo(request, env.DB, user, edit[1])
    if (view || (pathname === '/api/feed' && method === 'GET')) {
      // Set the cookie with the feed so concurrent playback requests share one identity.
      const existing = !user && readToken(request, guestCookie)
      const token = user ? null : existing || random(32)
      const response = view ? await recordView(env.DB, user, view[1], token) : await feed(env.DB, user)
      if (token && !existing) {
        response.headers.set('Set-Cookie', guestCookie + '=' + token +
          '; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=31536000')
      }
      return response
    }
    if (pathname === '/api/videos' && method === 'POST') return await upload(request, env, user)
    const video = videoPath.exec(pathname)
    if (video && method === 'DELETE') return await removeVideo(env, user, video[1])
    const thread = socialPath.exec(pathname)
    if (thread && (method === 'GET' || method === 'POST')) return await social(request, env.DB, user, thread[1])
    return json({error: 'Страница не найдена.'}, 404)
  } catch (error) {
    if (error instanceof ApiError) return json({error: error.message}, error.status)
    console.error('Ntube API', request.method, new URL(request.url).pathname.split('/')[2], error?.name,request.method==='POST' && new URL(request.url).pathname==='/api/videos'?String(error?.message).slice(0,140):'')
    return json({error: 'Не удалось выполнить запрос. Попробуйте ещё раз.'}, 500)
  }
}
