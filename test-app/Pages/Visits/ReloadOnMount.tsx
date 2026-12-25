import { router } from 'inertia-solidjs'
import { onSettled } from 'solid-js'

export default (props: { name: string }) => {
  onSettled(() => {
    router.reload({ only: ['name'] })
  })

  return <div>Name is {props.name}</div>
}
