import { Deferred, usePage } from 'inertia-solidjs'

const Message = () => {
  const page = usePage<{ message?: string }>()

  return <div id="message">{page.props.message}</div>
}

export default () => {
  return (
    <Deferred data="message" fallback={<div id="fallback">Loading message...</div>}>
      <Message />
    </Deferred>
  )
}
