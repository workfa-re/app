CREATE FUNCTION public.set_member_portrait(p_owner uuid, p_expected_url text, p_jpeg text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    owner_id uuid := auth.uid();
    old_url text;
    asset uuid := gen_random_uuid();
    encoded bytea;
    new_url text;
BEGIN
    SELECT avatar_url INTO old_url FROM public.profiles
      WHERE id = owner_id AND id = p_owner AND account_type IN ('job_provider','job_seeker') FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'account required' USING ERRCODE = '42501'; END IF;
    IF old_url IS DISTINCT FROM p_expected_url THEN
        RAISE EXCEPTION 'avatar changed' USING ERRCODE = '40001';
    END IF;
    IF p_jpeg IS NULL THEN
        DELETE FROM public.provider_profile_photos WHERE provider_id = owner_id;
    ELSE
        IF length(p_jpeg) > 262144 THEN RAISE EXCEPTION 'invalid portrait'; END IF;
        encoded := decode(p_jpeg, 'base64');
        IF octet_length(encoded) NOT BETWEEN 4 AND 196608
           OR substring(encoded FROM 1 FOR 3) <> decode('ffd8ff','hex')
           OR substring(encoded FROM octet_length(encoded)-1 FOR 2) <> decode('ffd9','hex') THEN
            RAISE EXCEPTION 'invalid portrait';
        END IF;
        INSERT INTO public.provider_profile_photos(provider_id,photo_id,jpeg)
            VALUES(owner_id,asset,encoded) ON CONFLICT(provider_id)
            DO UPDATE SET photo_id=excluded.photo_id,jpeg=excluded.jpeg;
        new_url := '/api/profile/avatar/' || asset::text || '.jpg';
    END IF;
    UPDATE public.profiles SET avatar_url = new_url WHERE id = owner_id;
    RETURN new_url;
END;
$$;

REVOKE ALL ON FUNCTION public.set_member_portrait(uuid,text,text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.set_member_portrait(uuid,text,text) TO authenticated;

-- Only the signed-in member can see their active family links. Public profile reads cannot access this list.
CREATE FUNCTION public.my_family_members()
RETURNS TABLE(profile_id uuid, name text, relationship text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT p.id, nullif(btrim(p.full_name),''), CASE WHEN r.child_id=auth.uid() THEN 'guardian' ELSE 'child' END
  FROM public.guardian_relationships r JOIN public.profiles p ON p.id=CASE WHEN r.child_id=auth.uid() THEN r.guardian_id ELSE r.child_id END
  WHERE r.status='active' AND auth.uid() IN (r.child_id,r.guardian_id)
  ORDER BY r.created_at,p.id;
$$;
REVOKE ALL ON FUNCTION public.my_family_members() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.my_family_members() TO authenticated;

-- Preserve the existing read, mute, block, queue and preview checks before adding communication metadata.
ALTER FUNCTION notification_private.apns_payload(public.notifications,text) RENAME TO apns_base_payload;
CREATE FUNCTION notification_private.apns_payload(n public.notifications, preview text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  payload jsonb := notification_private.apns_base_payload(n,preview);
  portrait uuid;
  sender uuid;
BEGIN
  IF payload IS NULL OR preview NOT IN ('sender','full') OR payload->>'message_id' IS NULL THEN RETURN payload; END IF;
  IF payload->>'conversation_kind'='direct' THEN
    SELECT m.sender_id INTO sender FROM public.chat_direct_messages m WHERE m.id=(payload->>'message_id')::uuid;
  ELSE
    SELECT m.sender_id INTO sender FROM public.messages m WHERE m.id=(payload->>'message_id')::uuid;
  END IF;
  IF sender IS NULL THEN RETURN payload; END IF;
  SELECT img.photo_id INTO portrait FROM public.provider_profile_photos img JOIN public.profiles p ON p.id=img.provider_id
    WHERE img.provider_id=sender AND p.avatar_url='/api/profile/avatar/'||img.photo_id::text||'.jpg';
  RETURN jsonb_set(payload,'{aps,mutable-content}','1'::jsonb) || jsonb_build_object('communication',
    jsonb_strip_nulls(jsonb_build_object('sender',sender,'portrait',portrait,'preview',preview)));
END;
$$;
REVOKE ALL ON FUNCTION notification_private.apns_payload(public.notifications,text),
  notification_private.apns_base_payload(public.notifications,text) FROM PUBLIC, anon, authenticated, service_role;
