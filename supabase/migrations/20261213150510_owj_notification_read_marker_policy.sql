ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
GRANT UPDATE (read_at) ON TABLE public.notifications TO authenticated;
DROP POLICY IF EXISTS "notifications recipient read marker" ON public.notifications;
CREATE POLICY "notifications recipient read marker"
ON public.notifications
AS RESTRICTIVE
FOR UPDATE
TO authenticated
USING (recipient_id = (SELECT auth.uid()))
WITH CHECK (recipient_id = (SELECT auth.uid()));