import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';

/** Schützt die Verwaltungs-API. Der verwendete Schlüssel steht danach in req.keyId. */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    req.keyId = this.auth.verifyKey(this.auth.credential(req.headers));
    if (this.auth.isProtected() && !req.keyId) throw new UnauthorizedException('Schlüssel fehlt oder ist ungültig.');
    return true;
  }
}
