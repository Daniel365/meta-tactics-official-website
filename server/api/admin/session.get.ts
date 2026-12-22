export default defineEventHandler((event) => {
  const username = sessionUsername(event)
  return {
    authed: username !== null,
    username: username && !username.startsWith('__') ? username : null,
    ...setupState(event),
  }
})
