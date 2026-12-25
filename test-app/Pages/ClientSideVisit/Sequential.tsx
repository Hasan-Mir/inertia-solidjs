import { router } from 'inertia-solidjs'

export default (props: { foo?: string; bar?: string }) => {
  const replaceSequentially = () => {
    router.replaceProp('foo', 'baz')
    router.replaceProp('bar', 'qux')
  }

  return (
    <div>
      <p>Foo: {props.foo ?? ''}</p>
      <p>Bar: {props.bar ?? ''}</p>

      <button onClick={replaceSequentially}>Replace foo and bar sequentially</button>
    </div>
  )
}
