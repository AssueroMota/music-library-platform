// Public support address already configured for the platform's purchase emails.
export const supportEmail = 'suporte.partiturasebases@gmail.com'
export const supportPhone = '(81) 98995-7462'
export const supportWhatsAppUrl = `https://wa.me/5581989957462?text=${encodeURIComponent('Olá! Vim da plataforma Music Library e gostaria de tirar algumas dúvidas.')}`

export function supportMailto(message = '') {
  return `mailto:${supportEmail}?subject=${encodeURIComponent('Dúvida sobre a Music Library')}&body=${encodeURIComponent(message.trim())}`
}
