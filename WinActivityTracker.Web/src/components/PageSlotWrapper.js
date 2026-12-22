// Thin wrapper that provides a reactive `pageActive` boolean to each
// preloaded/cached route view so background-mounted views pause polling
// while staying warm in DOM for zero-latency switching.
import { defineComponent, h, provide, toRef } from 'vue'

export default defineComponent({
  name: 'PageSlotWrapper',
  props: {
    component: { type: [Object, Function], required: true },
    active: { type: Boolean, default: true },
  },
  setup(props) {
    provide('pageActive', toRef(props, 'active'))
    return () => h(props.component)
  },
})
