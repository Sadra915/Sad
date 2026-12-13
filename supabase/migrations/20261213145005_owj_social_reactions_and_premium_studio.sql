-- Applied on production at 2026-12-13; social reactions and Premium style studio.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS sticker_pack_slug text;

CREATE TABLE IF NOT EXISTS public.story_reactions (
  story_id uuid NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reaction text NOT NULL CHECK (reaction IN ('like','love','laugh','wow','sad','support')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, story_id)
);

CREATE INDEX IF NOT EXISTS story_reactions_story_idx
  ON public.story_reactions(story_id, created_at DESC);
CREATE INDEX IF NOT EXISTS story_reactions_user_idx
  ON public.story_reactions(user_id, created_at DESC);

ALTER TABLE public.story_reactions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.story_reactions FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.story_reactions TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.story_reactions TO service_role;

DROP POLICY IF EXISTS "story reactions visible with story" ON public.story_reactions;
DROP POLICY IF EXISTS "story reactions own insert" ON public.story_reactions;
DROP POLICY IF EXISTS "story reactions own update" ON public.story_reactions;
DROP POLICY IF EXISTS "story reactions own delete" ON public.story_reactions;
DROP POLICY IF EXISTS "story reactions account restriction gate" ON public.story_reactions;

CREATE POLICY "story reactions visible with story"
ON public.story_reactions FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.stories s
    WHERE s.id = story_reactions.story_id
      AND s.status = 'approved'
      AND s.expires_at > now()
      AND (
        s.author_id = (SELECT auth.uid())
        OR private.is_admin()
        OR (
          NOT private.is_blocked(s.author_id, (SELECT auth.uid()))
          AND (
            s.visibility = 'public'
            OR (
              s.visibility = 'followers'
              AND EXISTS (
                SELECT 1 FROM public.user_follows f
                WHERE f.follower_id = (SELECT auth.uid())
                  AND f.followed_id = s.author_id
              )
            )
          )
        )
      )
  )
);

CREATE POLICY "story reactions own insert"
ON public.story_reactions FOR INSERT TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND (
    NOT private.is_restricted((SELECT auth.uid()), 'social')
    OR private.is_admin()
  )
  AND EXISTS (
    SELECT 1 FROM public.stories s
    WHERE s.id = story_reactions.story_id
      AND s.status = 'approved'
      AND s.expires_at > now()
      AND s.author_id <> (SELECT auth.uid())
      AND NOT private.is_blocked(s.author_id, (SELECT auth.uid()))
      AND (
        s.visibility = 'public'
        OR (
          s.visibility = 'followers'
          AND EXISTS (
            SELECT 1 FROM public.user_follows f
            WHERE f.follower_id = (SELECT auth.uid())
              AND f.followed_id = s.author_id
          )
        )
      )
  )
);

CREATE POLICY "story reactions own update"
ON public.story_reactions FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "story reactions own delete"
ON public.story_reactions FOR DELETE TO authenticated
USING (user_id = (SELECT auth.uid()));

CREATE POLICY "story reactions account restriction gate"
ON public.story_reactions AS RESTRICTIVE FOR ALL TO authenticated
USING (
  NOT private.is_restricted((SELECT auth.uid()), 'account')
  OR private.is_admin()
)
WITH CHECK (
  NOT private.is_restricted((SELECT auth.uid()), 'account')
  OR private.is_admin()
);

GRANT UPDATE (read_at) ON TABLE public.notifications TO authenticated;

CREATE OR REPLACE FUNCTION private.notify_social_reaction()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  recipient uuid;
  entity uuid;
  note_title text;
  note_body text;
BEGIN
  IF TG_TABLE_NAME = 'post_reactions' THEN
    entity := NEW.post_id;
    SELECT p.author_id INTO recipient
    FROM public.posts p
    WHERE p.id = NEW.post_id;
    note_title := 'واکنش تازه به پستت';
    note_body := CASE NEW.reaction
      WHEN 'like' THEN '❤️ به گزارش تو واکنش نشان داد.'
      WHEN 'love' THEN '😍 به گزارش تو واکنش نشان داد.'
      WHEN 'laugh' THEN '😂 به گزارش تو واکنش نشان داد.'
      WHEN 'wow' THEN '😮 به گزارش تو واکنش نشان داد.'
      WHEN 'sad' THEN '😢 به گزارش تو واکنش نشان داد.'
      ELSE '🫶 از گزارش تو حمایت کرد.'
    END;
  ELSE
    entity := NEW.story_id;
    SELECT s.author_id INTO recipient
    FROM public.stories s
    WHERE s.id = NEW.story_id;
    note_title := 'واکنش تازه به استوری';
    note_body := CASE NEW.reaction
      WHEN 'like' THEN '❤️ به استوری تو واکنش نشان داد.'
      WHEN 'love' THEN '😍 به استوری تو واکنش نشان داد.'
      WHEN 'laugh' THEN '😂 به استوری تو واکنش نشان داد.'
      WHEN 'wow' THEN '😮 به استوری تو واکنش نشان داد.'
      WHEN 'sad' THEN '😢 به استوری تو واکنش نشان داد.'
      ELSE '🫶 از استوری تو حمایت کرد.'
    END;
  END IF;

  IF recipient IS NOT NULL AND recipient <> NEW.user_id THEN
    INSERT INTO public.notifications(
      recipient_id, actor_id, event_type, entity_type, entity_id, title, body
    )
    VALUES (
      recipient, NEW.user_id, 'like',
      CASE WHEN TG_TABLE_NAME = 'post_reactions' THEN 'post' ELSE 'story' END,
      entity, note_title, note_body
    );
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.notify_social_reaction() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS owj_notify_post_reaction ON public.post_reactions;
CREATE TRIGGER owj_notify_post_reaction
AFTER INSERT ON public.post_reactions
FOR EACH ROW EXECUTE FUNCTION private.notify_social_reaction();

DROP TRIGGER IF EXISTS owj_notify_story_reaction ON public.story_reactions;
CREATE TRIGGER owj_notify_story_reaction
AFTER INSERT ON public.story_reactions
FOR EACH ROW EXECUTE FUNCTION private.notify_social_reaction();

CREATE OR REPLACE FUNCTION private.guard_profile_cosmetics()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  selected_slug text;
BEGIN
  FOREACH selected_slug IN ARRAY ARRAY[
    NEW.avatar_preset_slug,
    NEW.avatar_frame_slug,
    NEW.profile_theme_slug,
    NEW.chat_theme_slug,
    NEW.message_effect_slug,
    NEW.sticker_pack_slug
  ] LOOP
    IF selected_slug IS NOT NULL AND NOT EXISTS (
      SELECT 1
      FROM public.cosmetic_catalog c
      WHERE c.slug = selected_slug
        AND c.is_active = true
        AND (
          c.tier = 'free'
          OR (
            EXISTS (
              SELECT 1 FROM public.profiles p
              WHERE p.id = NEW.id
                AND p.premium_tick = true
                AND (p.premium_expires_at IS NULL OR p.premium_expires_at > now())
            )
            AND EXISTS (
              SELECT 1 FROM public.user_cosmetics uc
              WHERE uc.user_id = NEW.id AND uc.cosmetic_id = c.id
            )
          )
        )
    ) THEN
      RAISE EXCEPTION 'Cosmetic is not available for this account';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS profiles_guard_cosmetics ON public.profiles;
CREATE TRIGGER profiles_guard_cosmetics
BEFORE INSERT OR UPDATE OF
  avatar_preset_slug, avatar_frame_slug, profile_theme_slug,
  chat_theme_slug, message_effect_slug, sticker_pack_slug
ON public.profiles
FOR EACH ROW EXECUTE FUNCTION private.guard_profile_cosmetics();

REVOKE ALL ON FUNCTION private.guard_profile_cosmetics() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.equip_profile_cosmetic(p_cosmetic_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_slug text;
  v_type text;
  v_tier text;
  v_is_premium boolean := false;
  v_is_owned boolean := false;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT c.slug, c.cosmetic_type, c.tier
    INTO v_slug, v_type, v_tier
  FROM public.cosmetic_catalog AS c
  WHERE c.id = p_cosmetic_id AND c.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cosmetic is unavailable';
  END IF;

  IF v_tier = 'premium' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = v_user_id
        AND p.premium_tick = true
        AND (p.premium_expires_at IS NULL OR p.premium_expires_at > now())
    ) INTO v_is_premium;
    SELECT EXISTS (
      SELECT 1 FROM public.user_cosmetics uc
      WHERE uc.user_id = v_user_id AND uc.cosmetic_id = p_cosmetic_id
    ) INTO v_is_owned;
    IF NOT v_is_premium AND NOT v_is_owned THEN
      RAISE EXCEPTION 'Premium cosmetic entitlement required';
    END IF;
  END IF;

  CASE v_type
    WHEN 'avatar' THEN UPDATE public.profiles SET avatar_preset_slug = v_slug WHERE id = v_user_id;
    WHEN 'avatar_frame' THEN UPDATE public.profiles SET avatar_frame_slug = v_slug WHERE id = v_user_id;
    WHEN 'profile_theme' THEN UPDATE public.profiles SET profile_theme_slug = v_slug WHERE id = v_user_id;
    WHEN 'chat_theme' THEN UPDATE public.profiles SET chat_theme_slug = v_slug WHERE id = v_user_id;
    WHEN 'message_effect' THEN UPDATE public.profiles SET message_effect_slug = v_slug WHERE id = v_user_id;
    WHEN 'sticker_pack' THEN UPDATE public.profiles SET sticker_pack_slug = v_slug WHERE id = v_user_id;
    ELSE RAISE EXCEPTION 'This cosmetic type cannot be equipped';
  END CASE;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION private.equip_profile_cosmetic(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.equip_profile_cosmetic(uuid) TO authenticated;

INSERT INTO public.cosmetic_catalog(slug,name,description,cosmetic_type,tier,is_animated,config)
VALUES
  ('frame-sunset-wave','موج طلایی','قاب متحرک با موج‌های غروب','avatar_frame','premium',true,'{"style":"sunset-wave","accent":"gold"}'::jsonb),
  ('frame-stardust','غبار ستاره','حلقهٔ ستاره‌ای درخشان','avatar_frame','premium',true,'{"style":"stardust","accent":"violet"}'::jsonb),
  ('frame-rainbow-halo','هالهٔ رنگین‌کمان','قاب رنگی نرم با حرکت آهسته','avatar_frame','premium',true,'{"style":"rainbow-halo","accent":"rainbow"}'::jsonb),
  ('frame-snow-globe','گوی برفی','ذرات برف آرام دور آواتار','avatar_frame','premium',true,'{"style":"snow-globe","accent":"ice"}'::jsonb),
  ('theme-saffron-dusk','غروب زعفرانی','طیف گرم و آرام کویر در غروب','profile_theme','premium',true,'{"theme":"saffron-dusk","accent":"saffron"}'::jsonb),
  ('theme-cumulus','ابرهای کومولوس','لایه‌های ابری روشن و نرم','profile_theme','premium',true,'{"theme":"cumulus","accent":"cloud"}'::jsonb),
  ('theme-ocean-breeze','نسیم آبی','تم خنک و مینیمال آبی','profile_theme','premium',false,'{"theme":"ocean-breeze","accent":"ocean"}'::jsonb),
  ('theme-meteor','بارش شهابی','درخشش بنفش و ستاره‌های آرام','profile_theme','premium',true,'{"theme":"meteor","accent":"violet"}'::jsonb),
  ('chat-calm-lagoon','تالاب آرام','حباب پیام با موج‌های فیروزه‌ای','chat_theme','premium',false,'{"theme":"calm-lagoon","accent":"teal"}'::jsonb),
  ('chat-saffron-glow','درخشش زعفران','حباب گرم با هایلایت طلایی','chat_theme','premium',true,'{"theme":"saffron-glow","accent":"gold"}'::jsonb),
  ('chat-night-sky','آسمان شب','حباب تیره با ستاره‌های کوچک','chat_theme','premium',true,'{"theme":"night-sky","accent":"indigo"}'::jsonb),
  ('effect-cloud-pop','پاپ ابری','ورود پیام با جهش نرم','message_effect','premium',true,'{"effect":"cloud-pop"}'::jsonb),
  ('effect-snowfall','برف ریز','افکت آرام ذرات برف','message_effect','premium',true,'{"effect":"snowfall"}'::jsonb),
  ('effect-golden-glint','درخشش طلایی','نقطهٔ نور کوتاه هنگام ارسال','message_effect','premium',true,'{"effect":"golden-glint"}'::jsonb),
  ('stickers-storm','استیکرهای طوفانی','ابر، باد و رعدوبرق','sticker_pack','premium',false,'{"pack":"storm"}'::jsonb),
  ('stickers-desert','استیکرهای کویر','خورشید، شن و آسمان گرم','sticker_pack','premium',false,'{"pack":"desert"}'::jsonb),
  ('stickers-night-sky','استیکرهای شب','ماه، ستاره و شهاب','sticker_pack','premium',false,'{"pack":"night-sky"}'::jsonb)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.user_cosmetics(user_id, cosmetic_id, granted_by)
SELECT p.id, c.id, NULL
FROM public.profiles p
CROSS JOIN public.cosmetic_catalog c
WHERE p.premium_tick = true
  AND (p.premium_expires_at IS NULL OR p.premium_expires_at > now())
  AND c.tier = 'premium'
  AND c.slug IN (
    'frame-sunset-wave','frame-stardust','frame-rainbow-halo','frame-snow-globe',
    'theme-saffron-dusk','theme-cumulus','theme-ocean-breeze','theme-meteor',
    'chat-calm-lagoon','chat-saffron-glow','chat-night-sky',
    'effect-cloud-pop','effect-snowfall','effect-golden-glint',
    'stickers-storm','stickers-desert','stickers-night-sky'
  )
ON CONFLICT (user_id, cosmetic_id) DO NOTHING;
