-- Optional: insert only records for which you have rights to use the listing data and image.
-- Replace these demo records with verified, licensed Bulgarian market examples.
insert into public.listings(title,subtitle,category,details,price_eur,image_url,source_name,source_url,status,verified_at)
values
('Примерен автомобил · 2021 г.','Демо запис — замени с проверена обява','Автомобили',array['2021 г.','Автоматик','Проверена цена'],42000,null,'Вътрешен демо запис',null,'draft',now());
