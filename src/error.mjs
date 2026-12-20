// Keep the CLI, Action and Python bridge on the same public error contract.
export function errorResult(error) {
  const message=error?.message
  const code=typeof message==='string' && /^[A-Z0-9_]{1,40}$/.test(message) ? message : 'INVALID_INPUT'
  return {version:2,status:'ERROR',exitCode:2,code}
}
