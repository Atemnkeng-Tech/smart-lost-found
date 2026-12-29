with u as (select array_agg(id order by created_at) ids from profiles)
insert into reports (user_id,type,item_name,category,colour,brand,description,location,event_date,details)
select ids[1],'lost','Tecno phone','Phone','Black','Tecno','Black Tecno phone with a clear case','University library',current_date-2,'Cracked top corner' from u;

with u as (select array_agg(id order by created_at) ids from profiles)
insert into reports (user_id,type,item_name,category,colour,brand,description,location,event_date)
select ids[2],'found','Tecno smartphone','Phone','Black','Tecno','Black phone in a clear case','Library entrance',current_date-1 from u;