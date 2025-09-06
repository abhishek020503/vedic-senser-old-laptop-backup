// src/types/User.ts

export interface User {
  name: string;
  barcodeId?: string;
  phoneNumber?: string;
  intensity: string;
}

export class UserUtils {
  static getPrimaryId(user: User): string {
    return user.barcodeId ?? user.phoneNumber ?? 'unknown';
  }

  static getUserId(user: User): string {
    return `${UserUtils.getPrimaryId(user)}@madmachines.in`;
  }

  static getExportName(user: User): string {
    return UserUtils.getPrimaryId(user);
  }

  static hasValidId(user: User): boolean {
    return !!(user.barcodeId || user.phoneNumber);
  }

  static validateUser(user: Partial<User>): string[] {
    const errors: string[] = [];

    if (!user.name || user.name.trim().length === 0) {
      errors.push('Name is required');
    }

    if (!user.barcodeId && !user.phoneNumber) {
      errors.push('Either Customer ID or Phone Number is required');
    }
    
    if (!user.intensity || user.intensity.trim().length === 0) {
      errors.push('Intensity is required');
    }

    if (
      user.phoneNumber &&
      !/^\+?[\d\s-]{10,}$/.test(user.phoneNumber.trim())
    ) {
      errors.push('Please enter a valid phone number');
    }

    return errors;
  }
}
