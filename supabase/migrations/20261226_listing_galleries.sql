-- At least five photos per published listing; keep legacy primary image as fallback.
alter table public.listings
  add column if not exists image_urls text[] not null default '{}';

update public.listings
set image_urls = array[image_url]
where coalesce(cardinality(image_urls), 0) = 0
  and image_url is not null
  and length(trim(image_url)) > 0;

-- Do not keep listings in the game unless they have a complete gallery.
update public.listings
set status = 'draft', verified_at = null
where status = 'published'
  and coalesce(cardinality(image_urls), 0) < 5;
