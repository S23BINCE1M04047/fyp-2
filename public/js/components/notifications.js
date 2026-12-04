/**
 * AEGIS-7 Notification & Toast Alert System
 * Manages operator toasts and unread notifications drawer.
 */

import { formatPreciseTime, escapeHtml } from '../utils/formatters.js';

class NotificationSystem {
  constructor() {
    this.notifications = [];
    this.unreadCount = 0;
    this.container = null;
    this.badgeElement = null;
    this.drawerElement = null;
    this.drawerListElement = null;
    this.init();
  }

  init() {
    // Create toast container if not present
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    this.container = container;

    this.badgeElement = document.getElementById('topbar-notif-badge');
    this.drawerElement = document.getElementById('notif-drawer');
    this.drawerListElement = document.getElementById('notif-drawer-list');

    // Notification bell button toggle
    const bellBtn = document.getElementById('btn-toggle-notifs');
    if (bellBtn) {
      bellBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggleDrawer();
      });
    }

    // Close drawer when clicking outside
    document.addEventListener('click', (e) => {
      if (this.drawerElement && this.drawerElement.classList.contains('open')) {
        if (!this.drawerElement.contains(e.target) && !bellBtn?.contains(e.target)) {
          this.closeDrawer();
        }
      }
    });

    // Clear notifications button in drawer
    const clearBtn = document.getElementById('btn-clear-notifs');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        this.clearAll();
      });
    }
  }

  /**
   * Display a transient toast notification
   * @param {string} title - Short notification heading
   * @param {string} message - Detail message
   * @param {'info'|'success'|'warning'|'critical'} [type='info'] - Severity
   * @param {number} [duration=4000] - Duration in ms
   */
  show(title, message, type = 'info', duration = 4500) {
    const item = {
      id: 'notif-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
      title,
      message,
      type,
      timestamp: new Date(),
      read: false
    };

    this.notifications.unshift(item);
    if (this.notifications.length > 50) this.notifications.pop();
    this.unreadCount++;
    this.updateBadge();
    this.renderDrawer();

    // Create toast DOM node
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.innerHTML = `
      <div class="toast-header">
        <span class="toast-tag">${type.toUpperCase()}</span>
        <strong class="toast-title">${escapeHtml(title)}</strong>
        <span class="toast-time">${formatPreciseTime(item.timestamp)}</span>
        <button class="toast-close" aria-label="Close">&times;</button>
      </div>
      <div class="toast-body">${escapeHtml(message)}</div>
    `;

    // Close on click
    const closeBtn = toast.querySelector('.toast-close');
    closeBtn.addEventListener('click', () => {
      this.dismissToast(toast);
    });

    this.container.appendChild(toast);

    // Auto dismiss
    if (duration > 0) {
      setTimeout(() => {
        this.dismissToast(toast);
      }, duration);
    }
  }

  dismissToast(toast) {
    if (!toast || toast.classList.contains('fade-out')) return;
    toast.classList.add('fade-out');
    setTimeout(() => {
      if (toast.parentNode) {
        toast.parentNode.removeChild(toast);
      }
    }, 250);
  }

  toggleDrawer() {
    if (!this.drawerElement) return;
    const isOpen = this.drawerElement.classList.contains('open');
    if (isOpen) {
      this.closeDrawer();
    } else {
      this.openDrawer();
    }
  }

  openDrawer() {
    if (!this.drawerElement) return;
    this.drawerElement.classList.add('open');
    this.unreadCount = 0;
    this.notifications.forEach(n => { n.read = true; });
    this.updateBadge();
    this.renderDrawer();
  }

  closeDrawer() {
    if (!this.drawerElement) return;
    this.drawerElement.classList.remove('open');
  }

  clearAll() {
    this.notifications = [];
    this.unreadCount = 0;
    this.updateBadge();
    this.renderDrawer();
    this.show('Notifications Cleared', 'Operator dismissed all active notification history.', 'info', 2000);
  }

  updateBadge() {
    if (!this.badgeElement) return;
    if (this.unreadCount > 0) {
      this.badgeElement.textContent = this.unreadCount > 99 ? '99+' : this.unreadCount;
      this.badgeElement.style.display = 'inline-flex';
    } else {
      this.badgeElement.style.display = 'none';
    }
  }

  renderDrawer() {
    if (!this.drawerListElement) return;

    if (this.notifications.length === 0) {
      this.drawerListElement.innerHTML = `
        <div class="notif-empty-state">
          <span>No active notifications. System operating normally.</span>
        </div>
      `;
      return;
    }

    this.drawerListElement.innerHTML = this.notifications.map(item => `
      <div class="notif-item ${item.type}">
        <div class="notif-item-header">
          <span class="notif-item-tag ${item.type}">${item.type.toUpperCase()}</span>
          <span class="notif-item-title">${escapeHtml(item.title)}</span>
          <span class="notif-item-time">${formatPreciseTime(item.timestamp)}</span>
        </div>
        <div class="notif-item-body">${escapeHtml(item.message)}</div>
      </div>
    `).join('');
  }
}

export const notifications = new NotificationSystem();
