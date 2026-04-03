import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.7.1"

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const body = await req.json();
    const { code, redirect_uri } = body;

    if (!code || !redirect_uri) {
      throw new Error("Missing authorization code or redirect_uri");
    }

    // Exchange the authorization code for tokens directly with Google
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        client_id: Deno.env.get('GOOGLE_CLIENT_ID') || '321122994240-jnd4emq1ad0pe1lugl8l9ihh9cbuushu.apps.googleusercontent.com',
        client_secret: Deno.env.get('GOOGLE_CLIENT_SECRET') || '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',
        code: code,
        grant_type: 'authorization_code',
        redirect_uri: redirect_uri
      })
    });

    const tokenData = await tokenResponse.json();

    if (!tokenResponse.ok) {
         throw new Error(`Google API: ${tokenData.error_description || tokenData.error || "Unknown Error"}`);
    }

    const { access_token, refresh_token, expires_in } = tokenData;

    // Initialize Supabase Admin Client
    const projectUrl = Deno.env.get('PROJECT_URL') || Deno.env.get('SUPABASE_URL') || '';
    const serviceRoleKey = Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

    if (!projectUrl || !serviceRoleKey) {
        throw new Error("Internal Config Error: Missing Supabase Admin Keys");
    }

    const supabaseAdmin = createClient(projectUrl, serviceRoleKey);

    // Verify user
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) throw new Error("Missing Authorization Header");

    const token = authHeader.replace('Bearer ', '');
    const { data: { user }, error: userError } = await supabaseAdmin.auth.getUser(token);

    if (userError || !user) {
      throw new Error('User Unauthorized: ' + (userError?.message || "No user found"));
    }

    const expiresAt = new Date();
    expiresAt.setSeconds(expiresAt.getSeconds() + (expires_in || 3600));

    // Upsert tokens 
    const { error: upsertError } = await supabaseAdmin
      .from('publisher_tokens')
      .upsert(
        {
          user_id: user.id,
          drive_access_token: access_token,
          ...(refresh_token ? { drive_refresh_token: refresh_token } : {}),
          token_expiry: expiresAt.toISOString(),
          updated_at: new Date().toISOString()
        },
        { onConflict: 'user_id' } 
      );

    if (upsertError) {
      throw new Error("Database Error: " + upsertError.message);
    }

    return new Response(
      JSON.stringify({ success: true }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
    )

  } catch (error) {
    console.error('[StoreTokens] Error:', error.message);
    return new Response(
      JSON.stringify({ success: false, error: error.message }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
    )
  }
})
