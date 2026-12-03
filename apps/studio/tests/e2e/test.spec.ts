import { expect, test } from '@playwright/test'

test.describe('App launch', () => {
  test('redirects root to /tabs/workspace', async ({ page }) => {
    await page.goto('/')
    await page.waitForURL(/\/tabs\/workspace/)
    await expect(page).toHaveURL(/\/tabs\/workspace/)
  })

  test('renders the workspace page with Studio content', async ({ page }) => {
    await page.goto('/tabs/workspace')
    // The page should have at least one .s-content element
    await expect(page.locator('.s-content').first()).toBeVisible()
  })
})

test.describe('Tab navigation', () => {
  test('navigates between all main tabs', async ({ page }) => {
    await page.goto('/tabs/workspace')

    // Navigate to Chat tab
    await page.click('[data-tab="chat"]')
    await page.waitForURL(/\/tabs\/chat/)
    await expect(page.locator('.s-content').first()).toBeVisible()

    // Navigate to World tab
    await page.click('[data-tab="world"]')
    await page.waitForURL(/\/tabs\/world/)
    await expect(page.locator('.s-content').first()).toBeVisible()

    // Navigate to Play tab
    await page.click('[data-tab="play"]')
    await page.waitForURL(/\/tabs\/play/)
    await expect(page.locator('.s-content').first()).toBeVisible()

    // Navigate to Me tab
    await page.click('[data-tab="me"]')
    await page.waitForURL(/\/tabs\/me/)
    await expect(page.locator('.s-content').first()).toBeVisible()

    // Navigate back to Workspace tab
    await page.click('[data-tab="workspace"]')
    await page.waitForURL(/\/tabs\/workspace/)
    await expect(page.locator('.s-content').first()).toBeVisible()
  })
})

test.describe('Tab bar visibility', () => {
  test('tab bar is present in the DOM', async ({ page }) => {
    await page.goto('/tabs/workspace')
    await expect(page.locator('[role="tablist"]')).toBeAttached()
  })

  test('all five tab buttons are rendered', async ({ page }) => {
    await page.goto('/tabs/workspace')
    const tabs = page.locator('[data-tab]')
    await expect(tabs).toHaveCount(5)
  })
})
