/* Replace after deployment: npx supabase gen types typescript --project-id <ref> > lib/database.types.ts */
export type Database = { public: { Tables: Record<string, { Row: any; Insert: any; Update: any; Relationships: [] }>; Functions: Record<string, { Args: any; Returns: any }> } };
