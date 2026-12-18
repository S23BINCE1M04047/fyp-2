/**
 * AEGIS-7 — Aerospace Technology Website Client Script
 * Handles navigation, mobile menu, scroll reveal animations, and contact form interactions.
 */

(function () {
  'use strict';

  // --- 0. Dark / Light Theme Toggle ---
  const themeToggleBtn = document.getElementById('theme-toggle');
  const applyTheme = (theme) => {
    const isLight = theme === 'light';
    if (isLight) {
      document.documentElement.setAttribute('data-theme', 'light');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    if (themeToggleBtn) {
      const iconEl = themeToggleBtn.querySelector('.theme-toggle-icon');
      const labelEl = themeToggleBtn.querySelector('.theme-toggle-label');
      if (iconEl) iconEl.textContent = isLight ? '🌙' : '☀️';
      if (labelEl) labelEl.textContent = isLight ? 'Dark' : 'Light';
      themeToggleBtn.setAttribute('aria-pressed', String(isLight));
    }
  };

  const savedTheme = localStorage.getItem('aegis-theme') === 'light' ? 'light' : 'dark';
  applyTheme(savedTheme);

  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', () => {
      const nextTheme = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      localStorage.setItem('aegis-theme', nextTheme);
      applyTheme(nextTheme);
    });
  }

  // --- 1. Sticky Navigation on Scroll ---
  const nav = document.getElementById('site-nav');
  if (nav) {
    const handleScroll = () => {
      if (window.scrollY > 40) {
        nav.classList.add('scrolled');
      } else {
        nav.classList.remove('scrolled');
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();
  }

  // --- 2. Mobile Navigation Toggle ---
  const navToggle = document.getElementById('nav-toggle');
  const navLinks = document.getElementById('nav-links');
  if (navToggle && navLinks) {
    navToggle.addEventListener('click', () => {
      navToggle.classList.toggle('open');
      navLinks.classList.toggle('open');
      document.body.style.overflow = navLinks.classList.contains('open') ? 'hidden' : '';
    });

    // Close mobile nav when clicking a link
    navLinks.querySelectorAll('a').forEach(link => {
      link.addEventListener('click', () => {
        navToggle.classList.remove('open');
        navLinks.classList.remove('open');
        document.body.style.overflow = '';
      });
    });
  }

  // --- 3. Scroll Reveal Animations (Intersection Observer) ---
  const revealElements = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window && revealElements.length > 0) {
    const observer = new IntersectionObserver((entries, obs) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          obs.unobserve(entry.target);
        }
      });
    }, {
      threshold: 0.12,
      rootMargin: '0px 0px -40px 0px'
    });

    revealElements.forEach(el => observer.observe(el));
  } else {
    // Fallback if IntersectionObserver is unsupported
    revealElements.forEach(el => el.classList.add('visible'));
  }

  // --- 4. Working Contact Form Validation & Submission ---
  const contactForm = document.getElementById('contact-form');
  const formStatus = document.getElementById('form-status');
  const btnSubmit = document.getElementById('btn-submit-contact');

  if (contactForm) {
    let isSubmitting = false;

    contactForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (isSubmitting) return;

      const nameInput = document.getElementById('contact-name');
      const emailInput = document.getElementById('contact-email');
      const orgInput = document.getElementById('contact-org');
      const subjectInput = document.getElementById('contact-subject');
      const msgInput = document.getElementById('contact-message');
      const hpInput = document.getElementById('contact-hp');

      const name = (nameInput?.value || '').trim();
      const email = (emailInput?.value || '').trim();
      const organization = (orgInput?.value || '').trim();
      const subject = (subjectInput?.value || '').trim();
      const message = (msgInput?.value || '').trim();
      const honeypot = (hpInput?.value || '').trim();

      // Basic Anti-spam Honeypot Check
      if (honeypot) {
        // Silently discard bot submission
        showStatus('error', 'Submission rejected. Anti-spam verification failed.');
        return;
      }

      // Client-side Validation
      if (!name) {
        showStatus('error', 'Please enter your full name.');
        nameInput?.focus();
        return;
      }

      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!email || !emailRegex.test(email)) {
        showStatus('error', 'Please provide a valid email address (e.g., name@domain.com).');
        emailInput?.focus();
        return;
      }

      if (!subject) {
        showStatus('error', 'Please enter a subject for your message.');
        subjectInput?.focus();
        return;
      }

      if (!message || message.length < 10) {
        showStatus('error', 'Please enter a message of at least 10 characters.');
        msgInput?.focus();
        return;
      }

      isSubmitting = true;
      if (btnSubmit) {
        btnSubmit.disabled = true;
        btnSubmit.innerHTML = '<span>Transmitting...</span>';
      }

      try {
        const response = await fetch('/api/contact', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, email, organization, subject, message })
        });

        if (response.ok) {
          const data = await response.json().catch(() => ({}));
          showStatus('success', data.message || 'Thank you for reaching out. Your message has been received by the AEGIS-7 project team.');
          contactForm.reset();
        } else {
          const errData = await response.json().catch(() => ({}));
          if (response.status === 501 || errData.configured === false) {
            showStatus('error', 'Direct email transmission is currently in demonstrator mode. Please contact the team directly at amannizami60@gmail.com or +92 333 4968413.');
          } else {
            showStatus('error', errData.error || 'Unable to transmit message. Please contact us directly at amannizami60@gmail.com.');
          }
        }
      } catch (err) {
        showStatus('error', 'Network error while transmitting. Please reach out directly to amannizami60@gmail.com or +92 333 4968413.');
      } finally {
        isSubmitting = false;
        if (btnSubmit) {
          btnSubmit.disabled = false;
          btnSubmit.innerHTML = '<span>Send Message</span><span>→</span>';
        }
      }
    });

    function showStatus(type, msg) {
      if (!formStatus) return;
      formStatus.className = `form-status ${type}`;
      formStatus.textContent = msg;
      formStatus.style.display = 'block';
      formStatus.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

})();
