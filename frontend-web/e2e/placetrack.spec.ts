import { test, expect } from '@playwright/test';

test.describe('PlaceTrack Web E2E Smoke & Auth Guard', () => {
  test('renders landing page and navigates to Email OTP login', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Streamlined placement drives');
    await page.getByRole('link', { name: 'Sign in with Email OTP' }).click();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole('heading', { name: 'Sign in to PlaceTrack' })).toBeVisible();
  });

  test('redirects unauthenticated visitors away from protected /tpo route', async ({ page }) => {
    await page.goto('/tpo');
    await expect(page).toHaveURL(/\/login/);
  });
});
