-- Run AFTER migration 7 and all tests pass.
notify pgrst, 'reload schema';

-- Real exchange rate (KHR per 1 USD). Change 4050 to today's rate.
insert into public.exchange_rates (khr_per_usd) values (4050);

-- Optional starter categories linked to your income codes
insert into public.categories (name, income_code) values
  ('CCTV Package', '0001'),
  ('Wireless Camera', '0002'),
  ('Check-up Service', '0003'),
  ('Installation & Repair Service', '0004'),
  ('Access Control & Door Lock', '0005'),
  ('WiFi Solution', '0006'),
  ('Accessories', '0007')
on conflict do nothing;
