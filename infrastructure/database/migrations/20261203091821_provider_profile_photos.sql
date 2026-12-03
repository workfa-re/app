-- Keep one small portrait per provider. Listing a profile never fetches image bytes.
CREATE TABLE public.provider_profile_photos (
    provider_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    photo_id uuid NOT NULL UNIQUE,
    jpeg bytea NOT NULL CHECK (octet_length(jpeg) BETWEEN 4 AND 196608)
);
ALTER TABLE public.provider_profile_photos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.provider_profile_photos FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.set_provider_portrait(p_expected_url text, p_jpeg text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    owner_id uuid := auth.uid();
    old_url text;
    asset uuid := gen_random_uuid();
    encoded bytea;
    new_url text;
BEGIN
    SELECT avatar_url INTO old_url FROM public.profiles
      WHERE id = owner_id AND account_type = 'job_provider' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'provider required' USING ERRCODE = '42501'; END IF;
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

-- An opaque rotating asset URL is public like the portrait itself. No owner
-- identifiers, directory listing or old photo versions can be read through it.
CREATE FUNCTION public.read_provider_portrait(p_photo_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT encode(jpeg, 'base64') FROM public.provider_profile_photos WHERE photo_id = p_photo_id;
$$;
REVOKE ALL ON FUNCTION public.set_provider_portrait(text,text), public.read_provider_portrait(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_provider_portrait(text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.read_provider_portrait(uuid) TO anon, authenticated;
