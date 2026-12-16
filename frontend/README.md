# Celia frontend

Run the two UIs independently:

```bash
npm run dev:customer  # http://127.0.0.1:5173
npm run dev:admin     # http://127.0.0.1:5174
```

To start both isolated UIs with one command, run `npm run dev:all`.

The customer and admin builds use separate Vite modes, so each port always
opens its intended UI. Use `npm run build:customer` and `npm run build:admin`
to create production builds for each UI.

Set `VITE_CUSTOMER_URL` when the customer build is hosted at a different URL
from the admin build. Local admin QR codes automatically point to
`http://127.0.0.1:5173/?table=N`.

This directory is reserved for the Celia client application. The backend API is
available under `backend/src/api`.
