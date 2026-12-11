import {
  LayoutDashboard,
  Building2,
  Users,
  MessageSquare,
  UserRoundPlus,
  CreditCard,
  Bot,
  Radio,
  LifeBuoy,
  BarChart3,
  Activity,
  ScrollText,
  ShoppingBag,
  CalendarDays,
  Megaphone,
  Gift,
  FileText,
  Mail,
  Brain,
  Workflow,
  UserRound,
  UserRoundX,
} from 'lucide-react';

const item = (id, label, icon) => ({
  id,
  label,
  icon,
});

export const adminNavGroups = [
  {
    title: 'Platform management',

    items: [
      item(
        'businesses',
        'Businesses',
        Building2
      ),

      item(
        'users',
        'Users Management',
        Users
      ),

      item(
        'deletion-requests',
        'Account Deletion Requests',
        UserRoundX
      ),

      item(
        'billing',
        'Plans & Billing',
        CreditCard
      ),

      item(
        'orders',
        'Order Overview',
        ShoppingBag
      ),

      item(
        'appointments',
        'Appointments',
        CalendarDays
      ),

      item(
        'campaigns',
        'Campaigns',
        Megaphone
      ),

      item(
        'templates',
        'Templates',
        FileText
      ),

      item(
        'referrals',
        'Referrals',
        Gift
      ),

      item(
        'announcements',
        'Product Announcements',
        Megaphone
      ),
    ],
  },

  {
    title: 'Bellbee Business AI',

    items: [
      item(
        'brain',
        'Bellbee AI Brain',
        Brain
      ),

      item(
        'bellbee-channels',
        'Bellbee Channels',
        Radio
      ),

      item('website-chat', 'Website Chatbot', MessageSquare),

      item(
        'support-inbox',
        'Support Inbox',
        MessageSquare
      ),

      item(
        'automation',
        'Support Automation',
        Workflow
      ),

      item(
        'ai-usage',
        'AI Usage & Reports',
        BarChart3
      ),
    ],
  },

  {
    title: 'Customer support',

    items: [
      item(
        'website-leads',
        'Website Leads',
        UserRoundPlus
      ),

      item(
        'contact-messages',
        'Contact Messages',
        Mail
      ),

      item(
        'website-conversations',
        'Website Chats',
        MessageSquare
      ),

      item(
        'support',
        'Support Tickets',
        LifeBuoy
      ),

      item(
        'suggestions',
        'Suggestion Box',
        MessageSquare
      ),
    ],
  },

  {
    title: 'Monitoring & security',

    items: [
      item(
        'ai-monitoring',
        'AI Monitoring',
        Bot
      ),

      item(
        'channels',
        'Channel Health',
        Radio
      ),

      item(
        'analytics',
        'Platform Analytics',
        BarChart3
      ),

      item(
        'system',
        'System Health',
        Activity
      ),

      item(
        'audit',
        'Audit Logs',
        ScrollText
      ),
    ],
  },

  {
    title: 'Account',

    items: [
      item(
        'profile',
        'My Profile',
        UserRound
      ),
    ],
  },
];

export const adminNavItems = [
  item(
    '',
    'Dashboard',
    LayoutDashboard
  ),

  ...adminNavGroups.flatMap(
    group => group.items
  ),
];