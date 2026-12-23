update public.districts set name = 'Kancheepuram' where id = 10 and name = 'Kanchipuram';
update public.districts set name = 'Kanniyakumari' where id = 11 and name = 'Kanyakumari';
update public.districts set name = 'The Nilgiris' where id = 18 and name = 'Nilgiris';
update public.districts set name = 'Tirupattur' where id = 31 and name = 'Tirupathur';
update public.districts set name = 'Thiruvarur' where id = 35 and name = 'Tiruvarur';
insert into public.districts (id, name) values (39, 'Puducherry'), (40, 'Karaikal')
on conflict (name) do nothing;
select setval(pg_get_serial_sequence('public.districts','id'), (select max(id) from public.districts));
