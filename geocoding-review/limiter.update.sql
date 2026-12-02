CREATE OR REPLACE FUNCTION public.consume_geocode_limit(p_user uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
    user_bucket text;
    day_bucket text;
    user_hits integer;
    day_hits integer;
BEGIN
    IF p_user IS NULL THEN
        RETURN false;
    END IF;

    user_bucket := 'user:' || p_user::text
        || ':' || to_char(now() AT TIME ZONE 'UTC',
        'YYYY-MM-DD-HH24');

    day_bucket := 'global:' ||
        to_char(now() AT TIME ZONE 'UTC',
        'YYYY-MM-DD');

    INSERT INTO public.geocode_limits AS g
        (bucket, hits)
    VALUES (user_bucket, 1)
    ON CONFLICT (bucket) DO UPDATE
    SET hits = g.hits + 1
    WHERE g.hits < 10
    RETURNING hits INTO user_hits;

    IF user_hits IS NULL THEN
        RETURN false;
    END IF;

    INSERT INTO public.geocode_limits AS g
        (bucket, hits)
    VALUES (day_bucket, 1)
    ON CONFLICT (bucket) DO UPDATE
    SET hits = g.hits + 1
    WHERE g.hits < 500
    RETURNING hits INTO day_hits;

    IF day_hits IS NULL THEN
        -- The exception rolls back both counter writes in this block.
        RAISE SQLSTATE 'PGL01';
    END IF;

    RETURN true;
EXCEPTION
    WHEN SQLSTATE 'PGL01' THEN
        RETURN false;
END;
$function$;
