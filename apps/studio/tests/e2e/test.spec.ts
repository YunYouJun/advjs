import { expect, test } from '@playwright/test'

test.describe('App launch', () => {
  test('renders the iOS landing page at root with Editor and Web workbench links', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('h1')).toBeVisible()
    await expect(page.locator('a[href="https://editor.advjs.org"]').first()).toBeVisible()
    await page.locator('a[href="/tabs/workspace"]').first().click()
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
  test('mobile tab bar is rendered on mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/tabs/workspace')
    await expect(page.locator('[role="tablist"]')).toBeVisible()
    await expect(page.locator('[role="tablist"] [data-tab]')).toHaveCount(4)
  })

  test('all four desktop navigation buttons are rendered on desktop viewport', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/tabs/workspace')
    await expect(page.locator('.sidebar-nav [data-tab]')).toHaveCount(4)
  })
})
