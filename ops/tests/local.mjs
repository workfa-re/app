import { execFileSync } from 'node:child_process'
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { account } from '../access.mjs'

const { API_URL: url, ANON_KEY: key, DB_URL: database } = process.env
if (
  ![5732, 5832].some(
    (port) => url === `http://127.0.0.1:${port}1` && new URL(database).host === `127.0.0.1:${port}2`,
  )
)
  throw Error('Run only against the isolated fixture on the test ports')
export const sql = (input) =>
  execFileSync('psql', [database, '-XAtq', '-v', 'ON_ERROR_STOP=1'], { input, encoding: 'utf8' }).trim()
const gateway = randomBytes(32).toString('hex')
export const newAccount = () => account({ url, key, gateway })
export function otp(secret) {
  const bits = Array.from(secret.replace(/=+$/, ''), (c) =>
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0'),
  ).join('')
  const bytes = Buffer.from(bits.match(/.{8}/g).map((x) => parseInt(x, 2)))
  const t = Buffer.alloc(8)
  t.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)))
  const h = createHmac('sha1', bytes).update(t).digest()
  return String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1000000).padStart(6, '0')
}

export async function fixtures() {
  const local = createClient(url, process.env.SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  sql(`insert into ops_private.gateway(key_digest) values(encode(sha256(convert_to('${gateway}','UTF8')),'hex'))
       on conflict(singleton) do update set key_digest=excluded.key_digest;`)
  async function person(name, role = '', age = 18) {
    const email = randomUUID() + '@example.test',
      password = randomBytes(22).toString('hex')
    const {
      data: { user },
      error,
    } = await local.auth.admin.createUser({ email, password, email_confirm: true })
    if (error) throw error
    const id = user.id
    sql(`insert into public.profiles values ('${id}','${name}',current_date-interval '${age} years');
      insert into public.user_system_roles select '${id}',id from public.system_roles where name='${role}';`)
    return { email, password, id }
  }
  async function report(
    by,
    against,
    reason = 'safety',
    scope = 'message',
    title = 'Einkaufshilfe am Samstag',
  ) {
    const job = randomUUID(),
      application = randomUUID(),
      message = randomUUID()
    const result = sql(`insert into public.jobs values ('${job}','${against.id}','${title}');
      insert into public.applications(id,user_id,job_id,message) values ('${application}','${by.id}','${job}','Hallo!');
      insert into public.messages(id,application_id,sender_id,kind,content)
        values ('${message}','${application}','${against.id}','chat','Können wir den Treffpunkt noch ändern?');
      begin;
      set local role authenticated;
      set local request.jwt.claims='{"sub":"${by.id}","role":"authenticated"}';
      select public.report_activity_item_scoped('${application}','${scope}','${reason}',
        'Ich möchte den Treffpunkt vor dem Termin klären.','${against.id}',${scope === 'message' ? "'" + message + "'" : 'null'},null);
      commit;`)
    if (!JSON.parse(result).ok) throw Error(result)
    return JSON.parse(result).report_id
  }
  return { person, report }
}
