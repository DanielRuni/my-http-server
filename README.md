# HTTP Server from Scratch

For this assignment I built an HTTP server using only Node.js's `net` module,
which means no Express or any other library that does the heavy lifting —
everything is written manually from scratch.

## How to run it

```bash
node server.js
```

Then open your browser and go to `http://localhost:3000`

## Routes

- `GET /api/hello` — returns a hello message with the current time
- `GET /api/users/:id` — returns a user by ID, for example `/api/users/42`
- `POST /api/users` — creates a user, expects a JSON body with `name` and `email`
- `GET /api/joke` — returns a random programmer joke 🎲 (my creative feature)

## Static files

Anything in the `public/` folder gets served automatically.
So `public/index.html` is accessible at `http://localhost:3000/index.html`.

## How it works

The server reads raw text from the network and manually parses it into a request
object (method, path, headers, body). It then matches the path to a route and
sends back a properly formatted HTTP response — all without any HTTP library.

I also built small helpers like `res.json()` and `res.send()` to make writing
route handlers cleaner, similar to how Express works.