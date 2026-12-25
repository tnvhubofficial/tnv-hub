CREATE INDEX IF NOT EXISTS profiles_department_search_idx ON public.profiles USING gin (department extensions.gin_trgm_ops);
