## Summary

Describe the change and the problem it solves.

## Type of Change

- [ ] Bug fix
- [ ] New feature / enhancement
- [ ] Provider or protocol integration
- [ ] Security hardening
- [ ] Documentation / examples
- [ ] Refactor / test improvement

## Verification

List the exact checks you ran locally:

- [ ] `npm run typecheck`
- [ ] `npm test`
- [ ] `npm run build`
- [ ] `npm run smoke`
- [ ] `npm run lint:secrets`

## Security & Compatibility Checklist

- [ ] No real API keys, tokens, credentials, or local machine paths are included.
- [ ] Core changes (`src/core/`) contain no Electron or DOM imports.
- [ ] Policy boundaries (`src/core/policy.ts`, `realPath`, `isSecretFile`, `cleanEnv`) are preserved or strengthened.
- [ ] New or modified behavior is covered by unit/integration tests.
- [ ] Relevant documentation (`README.md`, `docs/`, `CHANGELOG.md`) is updated if needed.
