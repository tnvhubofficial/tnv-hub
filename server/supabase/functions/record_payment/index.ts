// Keep legacy clients on the same proof, verification and receipt workflow as the portal.
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Content-Type': 'application/json',
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(
      JSON.stringify({ error: 'Method not allowed. Use POST.' }),
      { status: 405, headers: corsHeaders }
    );
  }

  const portal = Deno.env.get('PORTAL_URL');
  if (!portal || !portal.startsWith('https://')) {
    return new Response(JSON.stringify({ error: 'Configure PORTAL_URL for payments.' }), { status: 503, headers: corsHeaders });
  }
  const authorization = req.headers.get('Authorization');
  if (!authorization) return new Response('{}', { status: 401, headers: corsHeaders });
  try {
    const response = await fetch(new URL('/api/record-payment', portal), {
      method: 'POST', redirect: 'error',
      headers: { Authorization: authorization, 'Content-Type': 'application/json' },
      body: req.body
    });
    return new Response(response.body, { status: response.status, headers: corsHeaders });
  } catch {
    return new Response(JSON.stringify({ error: 'Payment service unavailable.' }), { status: 502, headers: corsHeaders });
  }
});
