import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { EXPO_PUSH_TOKEN, PUSH_EVENTS, type PushEvent } from '../push-events';

export class PushTokenDto {
  @IsString()
  @MaxLength(200)
  @Matches(EXPO_PUSH_TOKEN, { message: 'token must be an Expo push token' })
  token: string;
}

export class RegisterPushDeviceDto extends PushTokenDto {
  @IsIn(['ios', 'android'])
  platform: 'ios' | 'android';

  /** Language of the notification texts on this phone. */
  @IsIn(['uz', 'ru'])
  locale: 'uz' | 'ru';

  /** Kinds switched on; an empty list keeps the phone registered but silent. */
  @IsArray()
  @ArrayMaxSize(PUSH_EVENTS.length)
  @IsIn(PUSH_EVENTS, { each: true })
  events: PushEvent[];
}
