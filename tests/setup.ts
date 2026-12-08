import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach } from 'vitest'

// findBy* and waitFor give up after 1 s by default. With every test file running at once on a
// 2-core machine (GitHub's runners, or the release test on a busy server) a render can take longer,
// so they wait up to 5 s. A real failure still fails; it just takes longer to say so.
configure({ asyncUtilTimeout: 5000 })

afterEach(() => cleanup())
