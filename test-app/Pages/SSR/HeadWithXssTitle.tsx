import { Head } from 'inertia-solidjs'

export default (props: { title: string }) => {
  return (
    <>
      <Head title={props.title} />
      <div>
        <p>Head title escaping test</p>
      </div>
    </>
  )
}
