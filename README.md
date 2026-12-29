# Smart Lost and Found Management System
HTML, CSS, JavaScript, Supabase, GitHub, Netlify.

## Setup
1. Create a project at supabase.com and run `supabase/setup.sql`.
2. Put the project URL and anon key in `js/config.js`.
3. For a demo, turn off "Confirm email" in the Authentication email provider settings.
4. Open the folder with VS Code Live Server and register two accounts.
5. Run `supabase/demo.sql`.
6. Make an administrator:
   update profiles set role='admin'
   where id=(select id from auth.users where email='you@example.com');

## GitHub
git init
git add .
git commit -m "Smart Lost and Found"
git branch -M main
git remote add origin https://github.com/USERNAME/smart-lost-found.git
git push -u origin main

## Netlify
Add new project → Import from GitHub → choose the repository.
Leave the build command empty, publish directory `.`, then Deploy.
In Supabase Authentication → URL Configuration, set the Site URL to your Netlify address.

## Matching (threshold 60/100)
Category 30 (required), colour 15, brand 15, location 15, date 10, description 15.