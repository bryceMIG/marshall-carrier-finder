update carriers
set excluded = false, active = true
where lower(name) = 'citizens'
   or exists (
     select 1
     from jsonb_array_elements_text(aliases) as alias
     where lower(alias) like '%citizen%'
   );
