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
  });

  it('backend Dockerfile copies package.json (not lockfile) into runtime image', () => {
    const dockerfile = readRepoFile('backend/Dockerfile');
    assert.match(dockerfile, /FROM \$\{NODE_IMAGE\} AS runtime/);
    assert.match(dockerfile, /COPY --from=build \/app\/backend\/dist dist/);
    assert.match(dockerfile, /COPY --from=build \/app\/backend\/package\.json \.\//);
    assert.doesNotMatch(dockerfile, /COPY --from=build \/app\/backend\/package\*\.json \.\//);
    assert.match(dockerfile, /HEALTHCHECK/);
  });

  it('frontend Dockerfile provides default VITE_DB_API_BASE_URL and copies nginx.conf', () => {
    const dockerfile = readRepoFile('frontend/Dockerfile');
    assert.match(dockerfile, /ARG VITE_DB_API_BASE_URL=https:\/\/db\.gamepanel\.ovh\//);
    assert.match(dockerfile, /COPY frontend\/nginx\.conf \/etc\/nginx\/conf\.d\/default\.conf/);
    assert.match(dockerfile, /HEALTHCHECK/);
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
  });
});

describe('deploy shell scripts syntax', () => {
  it('passes bash -n on all deploy shell scripts', () => {
    const scripts = [
      'deploy/install.sh',
      'deploy/update.sh',
      'deploy/rollback.sh',
      'deploy/lib/common.sh',
      'deploy/lib/render-compose.sh',
      'deploy/lib/update-common.sh',
    ];
    for (const rel of scripts) {
      execFileSync('bash', ['-n', path.join(repoRoot, rel)], { stdio: 'pipe' });
    }
  });
});
