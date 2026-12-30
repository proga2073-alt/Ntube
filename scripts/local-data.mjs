import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync, readdirSync} from 'node:fs'

const sqlite = new DatabaseSync(':memory:')
sqlite.exec('PRAGMA foreign_keys=ON')
const drizzle = new URL('../drizzle/', import.meta.url)
for (const name of readdirSync(drizzle).filter(name => name.endsWith('.sql')).sort()) {
  for (const sql of readFileSync(new URL(name, drizzle), 'utf8').split('--> statement-breakpoint')) {
    if (sql.trim()) sqlite.exec(sql)
  }
}

const DB = {
  prepare(sql) {
    const stmt = sqlite.prepare(sql)
    return {
      values: [],
      bind(...values) { this.values = values; return this },
      async first(column) {
        const row = stmt.get(...this.values)
        return column ? row?.[column] ?? null : row ?? null
      },
      async all() { return {results: stmt.all(...this.values)} },
      async run() { return {meta: stmt.run(...this.values)} }
    }
  },
  async batch(statements) {
    return Promise.all(statements.map(s => s.all()))
  }
}
const store = new Map()
const BUCKET = {
  async put(k, v) {
    assert.ok(v instanceof ReadableStream || v instanceof ArrayBuffer)
    store.set(k,await new Response(v).blob())
  },
  async get(k, options = {}) {
    const file = store.get(k)
    if (!file) return null
    const {offset, length} = options.range || {offset: 0, length: file.size}
    return {body: file.slice(offset, offset + length).stream()}
  },
  async delete(keys) { for (const k of keys) store.delete(k) }
}
const env = {DB, BUCKET}

export {sqlite,store,env}
