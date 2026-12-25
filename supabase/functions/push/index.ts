// The `push` Edge Function: notifications on players' own devices
// (supabase/migrations/20261225140200_phone_notifications.sql says how the
// parts fit together). The logic is in handle.mjs and webpush.mjs.
//
//   POST /push/key   the public key a browser signs up with
//   POST /push/send  sends what is waiting; the database calls this
//
// Deployed by .github/workflows/functions-deploy.yml without JWT verification.
// Neither call needs one: the key is public, and `send` takes nothing from its
// caller, it only sends what the database had waiting anyway.

import { createClient } from 'npm:@supabase/supabase-js@2';
import { publicKey, sendWaiting } from './handle.mjs';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const supabase = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

const deps = {
  async rpc(fn: string, args: Record<string, unknown>) {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) throw new Error(`${fn}: ${error.message}`);
    return data;
  },
  fetch: (url: string, init: RequestInit) => fetch(url, init),
  log: (line: string) => console.warn(line),
  sendUrl: `${URL_}/functions/v1/push/send`,
  // Push services want an address for the sender. The project's own will do.
  subject: URL_,
};

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*, authorization',
  'content-type': 'application/json',
};
const answer = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: cors });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  const path = new URL(req.url).pathname;
  if (req.method !== 'POST') return answer(404, { ok: false });
  try {
    if (path.endsWith('/key')) return answer(200, { key: await publicKey(deps) });
    if (path.endsWith('/send')) { await sendWaiting(deps); return answer(200, { ok: true }); }
    return answer(404, { ok: false });
  } catch (e) {
    console.error(e);
    return answer(500, { ok: false });
  }
});
