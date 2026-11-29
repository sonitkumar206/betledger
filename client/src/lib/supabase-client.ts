// The single Supabase client used by the whole browser app.
import { createClient } from "@supabase/supabase-js";

// Production Supabase project — the anon key is public by design and safe to
// embed here because access is scoped by Row Level Security policies.
const SUPABASE_URL = "https://njzenabzfnbghufrkequ.supabase.co";
const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5qemVuYWJ6Zm5iZ2h1ZnJrZXF1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODYwNDk0NzcsImV4cCI6MjEwMTYyNTQ3N30.m7FMYuCk55evaoLQjefyIAV4aL9iNZ7IeFTOPJZt6Ic";

// Create the shared client. Sessions are not persisted because the app has no
// user accounts — it talks to Supabase with the anon role only.
export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: false },
});
