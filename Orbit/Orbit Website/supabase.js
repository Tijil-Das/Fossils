const { createClient } = supabase;
const sb = createClient(
  'https://wqpkigvdbxuzpjthnkyv.supabase.co',
  'sb_publishable_yKnFz2NhIk-HwKal1huTBg_5mwcYjg0'
);
window.sb = sb;
window.currentUser = null;
