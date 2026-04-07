-- 1. Enable Row Level Security (if not already enabled)
ALTER TABLE public.publisher_profile ENABLE ROW LEVEL SECURITY;

-- 2. Allow everyone to SELECT (read) publisher profiles
CREATE POLICY "Public read for publisher profiles" 
ON public.publisher_profile 
FOR SELECT 
USING (true);

-- 3. Allow users to insert their own publisher profile
CREATE POLICY "Users can insert their own publisher profile" 
ON public.publisher_profile 
FOR INSERT 
WITH CHECK (auth.uid() = publisher_id);

-- 4. Allow users to update their own publisher profile
CREATE POLICY "Users can update their own publisher profile" 
ON public.publisher_profile 
FOR UPDATE 
USING (auth.uid() = publisher_id);
