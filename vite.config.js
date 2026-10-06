import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';

const gazelleApplicationId = 'bEBeIfUTNkIux1wKbAND2VKFfQBZYqgZIruIFJ15BD4';
const gazelleCallbackUrl = 'https://localhost:5173/gazelle/callback';

let gazelleTokens = null;

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [
      react(),
      basicSsl(),
      {
        name: 'gazelle-poc',
        configureServer(server) {
          server.middlewares.use('/api/gazelle/authorize', (req, res) => {
            const params = new URLSearchParams({
              client_id: gazelleApplicationId,
              redirect_uri: gazelleCallbackUrl,
              response_type: 'code',
            });

            res.writeHead(302, {
              Location: `https://gazelleapp.io/developer/oauth/authorize?${params.toString()}`,
            });
            res.end();
          });

          server.middlewares.use('/api/gazelle/status', (req, res) => {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({
              connected: Boolean(gazelleTokens?.access_token),
            }));
          });

          server.middlewares.use('/api/gazelle/pianos', async (req, res) => {
            res.setHeader('Content-Type', 'application/json');

            if (!gazelleTokens?.access_token) {
              res.statusCode = 401;
              res.end(JSON.stringify({ error: 'Gazelle is not connected.' }));
              return;
            }

            try {
              const response = await fetch('https://gazelleapp.io/graphql/private', {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${gazelleTokens.access_token}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  query: `query GetPianos {
                    allPianos(first: 10) {
                      totalCount
                      pageInfo {
                        hasNextPage
                        endCursor
                      }
                      nodes {
                        id
                        referenceId
                        make
                        model
                        serialNumber
                        year
                        type
                        size
                        location
                        status
                        lifecycleState
                        notes
                      }
                    }
                  }`,
                }),
              });

              const data = await response.json();

              if (!response.ok) {
                res.statusCode = response.status;
              }

              res.end(JSON.stringify(data));
            } catch (error) {
              res.statusCode = 500;
              res.end(JSON.stringify({ error: error.message }));
            }
          });

          server.middlewares.use('/gazelle/callback', async (req, res) => {
            const requestUrl = new URL(req.url, 'https://localhost:5173');
            const code = requestUrl.searchParams.get('code');
            const error = requestUrl.searchParams.get('error');

            if (error) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'text/html');
              res.end(`<h1>Gazelle authorization failed</h1><p>${error}</p><p>You can close this window.</p>`);
              return;
            }

            if (!code) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'text/html');
              res.end('<h1>Missing authorization code</h1><p>You can close this window.</p>');
              return;
            }

            if (!env.GAZELLE_APPLICATION_SECRET) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'text/html');
              res.end('<h1>Gazelle secret is not configured</h1><p>Set GAZELLE_APPLICATION_SECRET in your local .env file.</p>');
              return;
            }

            try {
              const body = new URLSearchParams({
                client_id: gazelleApplicationId,
                client_secret: env.GAZELLE_APPLICATION_SECRET,
                code,
                grant_type: 'authorization_code',
                redirect_uri: gazelleCallbackUrl,
              });

              const response = await fetch('https://gazelleapp.io/developer/oauth/token', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/x-www-form-urlencoded',
                },
                body,
              });

              const data = await response.json();

              if (!response.ok) {
                res.statusCode = response.status;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify(data));
                return;
              }

              gazelleTokens = data;

              res.setHeader('Content-Type', 'text/html');
              res.end(`<!doctype html>
<html>
  <body>
    <h1>Gazelle connected</h1>
    <p>Authorization succeeded. You can close this window.</p>
    <script>window.opener?.postMessage({ type: 'gazelle-connected' }, 'https://localhost:5173');</script>
  </body>
</html>`);
            } catch (error) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'text/html');
              res.end(`<h1>Gazelle connection failed</h1><p>${error.message}</p>`);
            }
          });
        },
      },
    ],
    server: {
      host: 'localhost',
      port: 5173,
      https: true,
    },
  };
});
