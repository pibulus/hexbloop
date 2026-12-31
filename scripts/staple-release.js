const { execFileSync } = require('child_process');
const path = require('path');

const DEFAULT_SIGN_IDENTITY = 'Developer ID Application: Pablo Alvarado (V433H655PN)';

function resolveSignIdentity() {
    const raw = (process.env.CSC_NAME || '').trim();
    if (!raw) return DEFAULT_SIGN_IDENTITY;
    if (/^[0-9A-Fa-f]{40}$/.test(raw) || raw.startsWith('Developer ID Application:')) return raw;
    return `Developer ID Application: ${raw}`;
}

module.exports = async function stapleRelease(context) {
    const dmgs = context.artifactPaths.filter(file => file.endsWith('.dmg'));
    if (dmgs.length !== 1 || path.basename(dmgs[0]) !== `Hexbloop-${require('../package.json').version}-arm64.dmg`) {
        throw new Error('Expected exactly the pinned arm64 Hexbloop DMG');
    }
    const dmg = dmgs[0];
    const identity = resolveSignIdentity();
    execFileSync('codesign', ['--force', '--timestamp', '--sign', identity, dmg], { stdio: 'inherit' });
    execFileSync('codesign', ['--verify', '--strict', dmg], { stdio: 'inherit' });
    execFileSync('xcrun', ['notarytool', 'submit', dmg, '--keychain-profile', 'AC_PASSWORD', '--wait'], { stdio: 'inherit' });
    execFileSync('xcrun', ['stapler', 'staple', dmg], { stdio: 'inherit' });
    execFileSync('xcrun', ['stapler', 'validate', dmg], { stdio: 'inherit' });
};
