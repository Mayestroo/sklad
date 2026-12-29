import { IsIn } from 'class-validator';

export class UpdateSalesDispatchStatusDto {
  @IsIn(['NOT_SHIPPED', 'SHIPPED'])
  status: 'NOT_SHIPPED' | 'SHIPPED';
}
