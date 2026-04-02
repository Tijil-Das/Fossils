-- Create the publisher_tokens table to store Google Drive OAuth credentials
CREATE TABLE IF NOT EXISTS public.publisher_tokens (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    drive_access_token TEXT NOT NULL,
    drive_refresh_token TEXT,
    token_expiry TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enable RLS (Row Level Security)
ALTER TABLE public.publisher_tokens ENABLE ROW LEVEL SECURITY;

-- Allow users to view their own tokens (for future-proofing, though Edge Functions use service_role)
CREATE POLICY "Users can view their own publisher tokens" ON public.publisher_tokens
    FOR SELECT USING (auth.uid() = user_id);

-- Ensure service_role can do anything (managed automatically by Supabase, but good to note)
-- Actually, we'll create an explicit policy for users to manage their own if we ever move logic to client
CREATE POLICY "Users can manage their own tokens" ON public.publisher_tokens
    FOR ALL USING (auth.uid() = user_id);
