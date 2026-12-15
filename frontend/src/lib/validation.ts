// A10: input rules shared by the forms (for quick feedback) and the mock backend (which re-checks
// everything, because a request doesn't have to come from our forms). Each returns an error
// message, or null when the value is fine.

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function checkEmail(email: string): string | null {
    const clean = email.trim();
    if (!clean || clean.length > 254 || !EMAIL.test(clean)) return 'Introdu o adresă de email validă.';
    return null;
}

export function checkNewPassword(password: string): string | null {
    if (password.length < 8) return 'Parola trebuie să aibă cel puțin 8 caractere.';
    if (password.length > 128) return 'Parola este prea lungă.';
    if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'Parola trebuie să conțină cel puțin o literă și o cifră.';
    return null;
}

export function checkName(name: string): string | null {
    const clean = name.trim();
    if (clean.length < 2) return 'Introdu numele complet.';
    if (clean.length > 80) return 'Numele este prea lung.';
    if (/[<>]/.test(clean)) return 'Numele conține caractere nepermise.';
    return null;
}

export type AddressFields = {
    fullName: string;
    phone: string;
    street: string;
    city: string;
    county: string;
    postalCode: string;
};

export function checkAddress(a: AddressFields): string | null {
    const nameError = checkName(a.fullName);
    if (nameError) return nameError;
    // Romanian numbers: 07xx xxx xxx or +40 7xx xxx xxx (landlines 02/03 too).
    if (!/^(\+40|0)[237]\d{8}$/.test(a.phone.replace(/[\s.-]/g, ''))) return 'Numărul de telefon nu este valid (ex. 0721 000 111).';
    if (a.street.trim().length < 3 || a.street.length > 120) return 'Completează strada și numărul.';
    if (a.city.trim().length < 2 || a.city.length > 60) return 'Completează localitatea.';
    if (a.county.trim().length < 2 || a.county.length > 40) return 'Completează județul.';
    if (!/^\d{6}$/.test(a.postalCode.trim())) return 'Codul poștal are 6 cifre.';
    return null;
}

// Product photos: only our own resized JPEG/PNG/WebP data URLs or https links.
// Blocks "javascript:" and other schemes that could run code when rendered.
export function checkImageUrl(url: string | undefined): string | null {
    if (url === undefined || url === '') return null;
    if (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(url)) {
        return url.length > 1_500_000 ? 'Imaginea este prea mare.' : null;
    }
    try {
        return new URL(url).protocol === 'https:' ? null : 'Imaginea trebuie să fie un link https.';
    } catch {
        return 'Imaginea nu este validă.';
    }
}
