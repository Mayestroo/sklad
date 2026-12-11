import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../common/prisma';
import { CreateDealDto } from '../dto';
import { DealStageSlug, type Prisma } from '@prisma/client';
import { pageArgs } from '../../../common/http/list-page';
import type { FilterDealsDto } from './dto/update-deal.dto';

const DEAL_INCLUDE = {
  counterparty: true,
  assignedUser: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.DealInclude;

export const DEAL_STAGES: DealStageSlug[] = [
  DealStageSlug.LEAD,
  DealStageSlug.QUALIFICATION,
  DealStageSlug.PROPOSAL,
  DealStageSlug.NEGOTIATION,
  DealStageSlug.WON,
  DealStageSlug.LOST,
];
import { assertTenantOwned } from '../../../common/prisma/assert-tenant-owned';
import { type SupportedCurrency } from '../../../../../shared/constants/currency';

/** ADR 0022: a nonzero deal amount without a currency is refused. */
function assertDealCurrency(
  amount: number,
  currency: string | null | undefined,
) {
  if (amount > 0 && !currency) {
    throw new BadRequestException(
      'Set the deal currency before saving a nonzero amount',
    );
  }
}

@Injectable()
export class CrmService {
  constructor(private readonly prisma: PrismaService) {}

  async createDeal(tenantId: string, dto: CreateDealDto) {
    const amount = Number(dto.amount ?? 0);
    assertDealCurrency(amount, dto.currency);
    await assertTenantOwned(this.prisma, tenantId, {
      counterparty: dto.counterpartyId,
      user: dto.assignedUserId,
    });
    return this.prisma.deal.create({
      data: {
        tenantId,
        counterpartyId: dto.counterpartyId,
        title: dto.title,
        stage: (dto.stage as DealStageSlug) || DealStageSlug.LEAD,
        amount,
        currency: dto.currency ?? null,
        assignedUserId: dto.assignedUserId || null,
      },
      include: {
        counterparty: true,
        assignedUser: { select: { id: true, firstName: true, lastName: true } },
      },
    });
  }

  /** Deals of the tenant, newest first, filtered by stage, customer and search. */
  async findDeals(tenantId: string, filters: FilterDealsDto = {}) {
    const where: Prisma.DealWhereInput = { tenantId };
    if (filters.stage) where.stage = filters.stage;
    if (filters.counterpartyId) where.counterpartyId = filters.counterpartyId;
    const search = filters.search?.trim();
    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { counterparty: { name: { contains: search, mode: 'insensitive' } } },
      ];
    }
    return this.prisma.deal.findMany({
      where,
      ...pageArgs(filters),
      include: DEAL_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
  }

  async findDeal(tenantId: string, dealId: string) {
    const deal = await this.prisma.deal.findFirst({
      where: { id: dealId, tenantId },
      include: DEAL_INCLUDE,
    });
    if (!deal) throw new NotFoundException('Deal not found');
    return deal;
  }

  /**
   * Per stage: how many deals and their amounts per currency (ADR 0023:
   * never summed across currencies; deals without a currency are counted
   * but carry no amount).
   */
  async summary(tenantId: string) {
    const rows = await this.prisma.deal.groupBy({
      by: ['stage', 'currency'],
      where: { tenantId },
      _count: { _all: true },
      _sum: { amount: true },
    });
    return DEAL_STAGES.map((stage) => {
      const mine = rows.filter((r) => r.stage === stage);
      return {
        stage,
        count: mine.reduce((n, r) => n + r._count._all, 0),
        totals: mine
          .filter((r) => r.currency && Number(r._sum.amount ?? 0) > 0)
          .map((r) => ({
            currency: r.currency as string,
            amount: Number(r._sum.amount),
          }))
          .sort((a, b) => a.currency.localeCompare(b.currency)),
      };
    });
  }

  async findKanbanBoard(tenantId: string) {
    const deals = await this.prisma.deal.findMany({
      where: { tenantId },
      include: {
        counterparty: true,
        assignedUser: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const stages: DealStageSlug[] = [
      DealStageSlug.LEAD,
      DealStageSlug.QUALIFICATION,
      DealStageSlug.PROPOSAL,
      DealStageSlug.NEGOTIATION,
      DealStageSlug.WON,
      DealStageSlug.LOST,
    ];
    const kanban: Record<string, typeof deals> = {};

    stages.forEach((stage) => {
      kanban[stage] = deals.filter(
        (d: { stage: DealStageSlug }) => d.stage === stage,
      );
    });

    return kanban;
  }

  async updateDealStage(
    tenantId: string,
    dealId: string,
    stage: DealStageSlug,
  ) {
    const deal = await this.prisma.deal.findFirst({
      where: { id: dealId, tenantId },
    });

    if (!deal) {
      throw new NotFoundException('Deal not found');
    }

    return this.prisma.deal.update({
      where: { tenantId, id: dealId },
      data: { stage },
      include: {
        counterparty: true,
        assignedUser: { select: { id: true, firstName: true, lastName: true } },
      },
    });
  }

  async updateDeal(
    tenantId: string,
    dealId: string,
    dto: {
      title?: string;
      amount?: number;
      currency?: SupportedCurrency;
      counterpartyId?: string;
      stage?: DealStageSlug;
      assignedUserId?: string | null;
    },
  ) {
    const deal = await this.prisma.deal.findFirst({
      where: { id: dealId, tenantId },
    });

    if (!deal) {
      throw new NotFoundException('Deal not found');
    }

    await assertTenantOwned(this.prisma, tenantId, {
      counterparty: dto.counterpartyId,
      user: dto.assignedUserId,
    });
    assertDealCurrency(
      dto.amount !== undefined ? Number(dto.amount) : Number(deal.amount),
      dto.currency ?? deal.currency,
    );

    return this.prisma.deal.update({
      where: { tenantId, id: dealId },
      data: {
        ...(dto.title !== undefined && { title: dto.title }),
        ...(dto.amount !== undefined && { amount: Number(dto.amount) }),
        ...(dto.currency !== undefined && { currency: dto.currency }),
        ...(dto.counterpartyId !== undefined && {
          counterpartyId: dto.counterpartyId,
        }),
        ...(dto.stage !== undefined && { stage: dto.stage }),
        ...(dto.assignedUserId !== undefined && {
          assignedUserId: dto.assignedUserId,
        }),
      },
      include: {
        counterparty: true,
        assignedUser: { select: { id: true, firstName: true, lastName: true } },
      },
    });
  }

  async deleteDeal(tenantId: string, dealId: string) {
    const deal = await this.prisma.deal.findFirst({
      where: { id: dealId, tenantId },
    });

    if (!deal) {
      throw new NotFoundException('Deal not found');
    }

    await this.prisma.deal.delete({
      where: { tenantId, id: dealId },
    });

    return { success: true, message: 'Deal deleted successfully' };
  }
}
