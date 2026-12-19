# Celia database

This directory contains the Supabase schema scripts used by the backend.

- `menu.sql` creates and updates the menu, ordering, conversation, and pipeline tables.
- `reset.sql` removes Celia's database objects and is intended for development teardown only.
- `customer_profiles.sql` creates the customer identity table used by sign in/sign up.
- `customer_preferences.sql` adds durable, user ID keyed chatbot preferences. Apply it to existing Supabase projects; fresh installs also get the table from `menu.sql`.
