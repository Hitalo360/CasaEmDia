import { getSupabaseConfig } from '../src/server/supabaseServer.js';

export default function handler(_req: any, res: any) {
  const supa = getSupabaseConfig();
  res.status(200).json({
    ok: true,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    supabaseClientConfigured: supa.isClientConfigured,
    supabaseServerConfigured: supa.isServerConfigured,
    supabaseServiceRoleValid: supa.serviceRoleValid,
  });
}
