update carriers
set active = false
where excluded = false
  and (
    lower(name) in (
      'avatar',
      'florida specialty',
      'gulfstream p&c',
      'southern fidelity insurance company',
      'st johns',
      'united p&c',
      'federated national',
      'lighthouse'
    )
    or exists (
      select 1
      from jsonb_array_elements_text(aliases) as alias
      where lower(alias) in (
        'avatar',
        'florida specialty',
        'gulfstream p&c',
        'gulfstream',
        'southern fidelity insurance company',
        'southern fidelity',
        'st johns',
        'st. johns',
        'united p&c',
        'upc',
        'federated national',
        'fednat',
        'lighthouse'
      )
    )
  );
