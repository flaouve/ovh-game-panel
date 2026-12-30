import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
}

describe('docker-compose.yml validation', () => {
  const compose = readRepoFile('docker-compose.yml');

  it('defaults Traefik HTTP/HTTPS host ports to 80 and 443 for ACME HTTP-01', () => {
    assert.match(compose, /"(\$\{HTTP_PORT:-80\}|80):80"/, 'Expected port 80 mapping to default to host port 80');
    assert.match(compose, /"(\$\{HTTPS_PORT:-443\}|443):443"/, 'Expected port 443 mapping to default to host port 443');
    assert.doesNotMatch(compose, /"8080:80"/, 'Hardcoded 8080:80 breaks Let\'s Encrypt ACME HTTP-01');
    assert.doesNotMatch(compose, /"4443:443"/, 'Hardcoded 4443:443 diverges from installer healthcheck on 443');
  });

  it('does not unconditionally disable SELinux labels with Podman-only syntax', () => {
    assert.doesNotMatch(
      compose,
      /^\s*-\s*label=disable\s*$/m,
      'Unconditional label=disable uses Podman syntax and disables SELinux MAC on all hosts'
    );
  });

  it('defines backend, frontend, and traefik services with expected networks', () => {
    assert.match(compose, /^  traefik:/m);
    assert.match(compose, /^  backend:/m);
    assert.match(compose, /^  frontend:/m);
    assert.match(compose, /name:\s*gamepanel-edge/);
    assert.match(compose, /external:\s*true/);
  });

  it('keeps Traefik API routing labels consistent with backend PORT', () => {
    assert.match(compose, /traefik\.http\.routers\.gamepanel_api\.rule=Host\(`\$\{DOMAIN\}`\) && PathPrefix\(`\/api`\)/);
    assert.match(compose, /traefik\.http\.services\.gamepanel_api\.loadbalancer\.server\.port=\$\{PORT:-3001\}/);
    assert.match(compose, /traefik\.http\.services\.gamepanel_front\.loadbalancer\.server\.port=8080/);
  });
});

describe('Dockerfiles and ignore files', () => {
  it('provides a root .dockerignore excluding secrets, .git, and node_modules', () => {
    const dockerignorePath = path.join(repoRoot, '.dockerignore');
    assert.equal(fs.existsSync(dockerignorePath), true, 'Expected root .dockerignore to exist');
    const content = fs.readFileSync(dockerignorePath, 'utf8');
    assert.match(content, /^\.git$/m);
    assert.match(content, /\*\*\/node_modules/);
    assert.match(content, /\*\*\/\.env/);
    assert.match(content, /^deploy$/m);
    assert.match(content, /^data$/m);
    assert.match(content, /^servers$/m);
    assert.match(content, /\*\*\/\*\.pem/);
    assert.match(content, /\*\*\/\*\.key/);
  });

  it('backend Dockerfile copies package.json (not lockfile) into runtime image', () => {
    const dockerfile = readRepoFile('backend/Dockerfile');
    assert.match(dockerfile, /FROM \$\{NODE_IMAGE\} AS runtime/);
    assert.match(dockerfile, /COPY --from=build \/app\/backend\/dist dist/);
    assert.match(dockerfile, /COPY --from=build \/app\/backend\/package\.json \.\//);
    assert.doesNotMatch(dockerfile, /COPY --from=build \/app\/backend\/package\*\.json \.\//);
    assert.match(dockerfile, /HEALTHCHECK/);
  });

  it('frontend Dockerfile provides default VITE_DB_API_BASE_URL, FQDN base images, and copies nginx.conf', () => {
    const dockerfile = readRepoFile('frontend/Dockerfile');
    assert.match(dockerfile, /ARG NODE_IMAGE=docker\.io\/library\/node:24-alpine3\.24/);
    assert.match(dockerfile, /ARG NGINX_IMAGE=docker\.io\/nginxinc\/nginx-unprivileged:1\.31-alpine3\.24/);
    assert.match(dockerfile, /ARG VITE_DB_API_BASE_URL=https:\/\/db\.gamepanel\.ovh\//);
    assert.match(dockerfile, /COPY frontend\/nginx\.conf \/etc\/nginx\/conf\.d\/default\.conf/);
    assert.match(dockerfile, /HEALTHCHECK/);
  });

  it('backend Dockerfile uses FQDN docker.io base image for Podman short-name enforcing hosts', () => {
    const dockerfile = readRepoFile('backend/Dockerfile');
    assert.match(dockerfile, /ARG NODE_IMAGE=docker\.io\/library\/node:24-alpine3\.24/);
  });

  it('frontend/nginx.conf configures SPA fallback, server_tokens off, and security headers', () => {
    const nginxPath = path.join(repoRoot, 'frontend/nginx.conf');
    assert.equal(fs.existsSync(nginxPath), true, 'Expected frontend/nginx.conf to exist');
    const conf = fs.readFileSync(nginxPath, 'utf8');
    assert.match(conf, /listen\s+8080;/);
    assert.match(conf, /server_tokens\s+off;/);
    assert.match(conf, /try_files\s+\$uri\s+\$uri\/\s+\/index\.html;/);
    assert.match(conf, /add_header\s+X-Content-Type-Options\s+"nosniff"\s+always;/);
    assert.match(conf, /add_header\s+X-Frame-Options\s+"SAMEORIGIN"\s+always;/);
    assert.match(conf, /add_header\s+Referrer-Policy\s+"strict-origin-when-cross-origin"\s+always;/);
    assert.match(conf, /add_header\s+Permissions-Policy\s+"camera=\(\), microphone=\(\), geolocation=\(\)"\s+always;/);
  });
});

describe('deploy shell scripts syntax', () => {
  function findShellScripts(dir) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        out.push(...findShellScripts(full));
      } else if (entry.isFile() && entry.name.endsWith('.sh')) {
        out.push(full);
      }
    }
    return out.sort();
  }

  it('passes bash -n on all deploy shell scripts', () => {
    const scripts = findShellScripts(path.join(repoRoot, 'deploy'));
    assert.ok(scripts.length >= 8, `Expected at least 8 deploy scripts, found ${scripts.length}`);
    for (const scriptPath of scripts) {
      execFileSync('bash', ['-n', scriptPath], { stdio: 'pipe' });
    }
  });

  it('scopes images.yml workflow permissions to contents: read at top level', () => {
    const workflow = readRepoFile('.github/workflows/images.yml');
    const topLevelPerms = workflow.match(/^permissions:\n((?:  [^\n]+\n)+)/m);
    assert.ok(topLevelPerms, 'Expected top-level permissions block in images.yml');
    assert.match(topLevelPerms[1], /contents:\s*read/);
    assert.doesNotMatch(topLevelPerms[1], /packages:\s*write/);
  });

  it('pins updater image tag in install.sh and update.sh instead of coupling to fork APP_VERSION', () => {
    const installSh = readRepoFile('deploy/install.sh');
    const updateSh = readRepoFile('deploy/update.sh');
    assert.match(installSh, /docker\.io\/ovhcom\/gamepanel-updater:1\.6\.0/);
    assert.doesNotMatch(installSh, /updater_image="ovhcom\/gamepanel-updater:\$\{APP_VERSION\}"/);
    assert.match(updateSh, /docker\.io\/ovhcom\/gamepanel-updater:1\.6\.0/);
    assert.doesNotMatch(updateSh, /ovhcom\/gamepanel-updater:\$\(read_app_version/);
  });
});
