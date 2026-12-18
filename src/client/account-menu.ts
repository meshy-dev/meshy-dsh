// The Meshy page's avatar menu (studio-page.tsx AvatarMenu), after the website header's
// (meshy-webapp components/shared/Header/AvatarMenu.tsx) and its mobile account menu
// (components/shared/SidebarAccountMenu.tsx): the rows in order, and where its links go.
import { SITES, type Site } from './sites.ts'

/**
 * The rows under the head, in order. My profile sits in the head beside the name, as the mobile
 * menu has it; plugin info opens the account and plugin settings; Log out ends the menu.
 */
export const MENU_ITEMS = ['plugin', 'star', 'about'] as const
export type MenuItem = (typeof MENU_ITEMS)[number]

/**
 * Where the menu's links go on the account's site. The website's My profile is the community page
 * `/@{uid}`, a handle the CLI's sign-in does not carry (only the name, the email and the account id,
 * and `/@{id}` is "User not found"), so it opens the profile settings, whose View profile goes on
 * to that page. About us is the site's home, as Get credits is its pricing.
 */
export function menuLinks(site: Site): { profile: string; about: string } {
  const { web } = SITES[site]
  return { profile: `${web}/settings/profile`, about: web }
}
