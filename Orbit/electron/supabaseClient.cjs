const { createClient } = require('@supabase/supabase-js');

const supabase = createClient(
  'https://wqpkigvdbxuzpjthnkyv.supabase.co',
  'sb_publishable_yKnFz2NhIk-HwKal1huTBg_5mwcYjg0'
);

module.exports = { supabase };
