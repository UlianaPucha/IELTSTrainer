import { createTheme, MantineProvider, Popover } from '@mantine/core'
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'

beforeEach(() => {
  // Mantine uses these browser APIs for color scheme and the segmented control.
  vi.stubGlobal('matchMedia', (media) => ({
    media,
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }))
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

// Keep real portals, but jsdom cannot tell whether an anchor has scrolled out of view.
const testTheme = createTheme({ components: {
  Popover: Popover.extend({ defaultProps: { hideDetached: false } }),
} })

function TestProvider({ children }) {
  return <MantineProvider theme={testTheme}>{children}</MantineProvider>
}

export function renderWithMantine(component) {
  return render(component, { wrapper: TestProvider })
}
