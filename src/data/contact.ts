// Public support address already configured for the platform's purchase emails.
export const supportEmail = 'suporte.partiturasebases@gmail.com'
export const supportPhone = '(44) 08808-1324'
export const supportWhatsAppUrl = `https://wa.me/55${supportPhone.replace(/\D/g, '')}?text=${encodeURIComponent('Olá! Vim da plataforma Music Library e gostaria de tirar algumas dúvidas.')}`

export function supportMailto(message = '') {
  return `mailto:${supportEmail}?subject=${encodeURIComponent('Dúvida sobre a Music Library')}&body=${encodeURIComponent(message.trim())}`
}
