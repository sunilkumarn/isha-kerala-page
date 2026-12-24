-- 188: the centres' names in Malayalam, for PRODUCTION. DATA only. Safe to run more than once.
--
-- Malayalam messages show the centre's name from cities.name_ml. SQL 177 added that column empty on production, so the Messages screen
-- says "Missing for this request: Centre name". These are the names staging has (Settings, Centres), read on 2026-12-24.
-- Only an empty name is filled, matched on the centre's English name: a name someone already typed on production is kept, and a centre
-- that is not in this list is left alone. Any name can be changed later in Settings, Centres.

update public.cities c set name_ml = v.ml
  from (values
    ('Alappuzha', 'ആലപ്പുഴ'),
    ('All Kerala', 'കേരളം മുഴുവൻ'),
    ('Aluva', 'ആലുവ'),
    ('Angadipuram', 'അങ്ങാടിപ്പുറം'),
    ('Aranmula', 'ആറന്മുള'),
    ('Attingal', 'ആറ്റിങ്ങൽ'),
    ('Bandadka', 'ബന്തടുക്ക'),
    ('Cheemeni', 'ചീമേനി'),
    ('Chengannur', 'ചെങ്ങന്നൂർ'),
    ('Cherthala', 'ചേർത്തല'),
    ('Ernakulam', 'എറണാകുളം'),
    ('Idukki', 'ഇടുക്കി'),
    ('Isha Yoga Center Coimbatore', 'ഈശ യോഗ സെന്റർ കോയമ്പത്തൂർ'),
    ('Kanhangad', 'കാഞ്ഞങ്ങാട്'),
    ('Kannur', 'കണ്ണൂർ'),
    ('Kasargode', 'കാസർഗോഡ്'),
    ('Kodungallur', 'കൊടുങ്ങല്ലൂർ'),
    ('Kollam', 'കൊല്ലം'),
    ('Kottarakkara', 'കൊട്ടാരക്കര'),
    ('Kottayam', 'കോട്ടയം'),
    ('Kozhikode', 'കോഴിക്കോട്'),
    ('Kumily', 'കുമളി'),
    ('Malappuram', 'മലപ്പുറം'),
    ('Manjeri', 'മഞ്ചേരി'),
    ('Mavelikara', 'മാവേലിക്കര'),
    ('Ottapalam', 'ഒറ്റപ്പാലം'),
    ('Palakkad', 'പാലക്കാട്'),
    ('Palode', 'പാലോട്'),
    ('Pandalam', 'പന്തളം'),
    ('Pathanamthitta', 'പത്തനംതിട്ട'),
    ('Pattambi', 'പട്ടാമ്പി'),
    ('Thalassery', 'തലശ്ശേരി'),
    ('Thiruvalla', 'തിരുവല്ല'),
    ('Thiruvananthapuram', 'തിരുവനന്തപുരം'),
    ('Thodupuzha', 'തൊടുപുഴ'),
    ('Thrissur', 'തൃശ്ശൂർ'),
    ('Tripunithura', 'തൃപ്പൂണിത്തുറ'),
    ('Vaikom', 'വൈക്കം'),
    ('Vatakara', 'വടകര'),
    ('Wayanad', 'വയനാട്')
  ) v(en, ml)
 where lower(btrim(c.name)) = lower(btrim(v.en)) and btrim(coalesce(c.name_ml, '')) = '';

-- Result: the centres still without a Malayalam name. No rows: all of them have one.
select name as still_without_a_malayalam_name from public.cities where btrim(coalesce(name_ml, '')) = '' order by name;
