import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://wqpkigvdbxuzpjthnkyv.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndxcGtpZ3ZkYnh1enBqdGhua3l2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQyODgxODQsImV4cCI6MjA4OTg2NDE4NH0.qXTSjSIrPrEDGJUI0JEEdf2CVxWpQN8LhEO54kuZv6g';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
