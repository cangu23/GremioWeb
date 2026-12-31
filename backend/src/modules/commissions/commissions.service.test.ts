import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockUserFindUnique,
  mockArtistFindUnique,
  mockArtistFindFirst,
  mockServiceFindUnique,
  mockServiceCreate,
  mockOrderCreate,
  mockOrderFindUnique,
  mockOrderUpdate,
  mockReviewCreate,
  mockNotifCreate,
} = vi.hoisted(() => ({
  mockUserFindUnique: vi.fn(),
  mockArtistFindUnique: vi.fn(),
  mockArtistFindFirst: vi.fn(),
  mockServiceFindUnique: vi.fn(),
  mockServiceCreate: vi.fn(),
  mockOrderCreate: vi.fn(),
  mockOrderFindUnique: vi.fn(),
  mockOrderUpdate: vi.fn(),
  mockReviewCreate: vi.fn(),
  mockNotifCreate: vi.fn(),
}));

vi.mock('../../database/prisma', () => ({
  default: {
    user: { findUnique: mockUserFindUnique },
    artistProfile: { findUnique: mockArtistFindUnique, findFirst: mockArtistFindFirst },
    commissionService: { findUnique: mockServiceFindUnique, create: mockServiceCreate },
    commissionOrder: { create: mockOrderCreate, findUnique: mockOrderFindUnique, update: mockOrderUpdate },
    commissionReview: { create: mockReviewCreate },
    notification: { create: mockNotifCreate },
  },
}));

import { buildWatermarkedWipUrl } from '@gremio-estelar/shared';
import {
  createOrder,
  createReview,
  createService,
  getArtistPublicProfile,
  updateOrderStatus,
} from './commissions.service';

describe('commissions.service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockNotifCreate.mockResolvedValue({});
  });

  it('buildWatermarkedWipUrl inyecta marca de agua en Cloudinary y no duplica', () => {
    const raw = 'https://res.cloudinary.com/demo/image/upload/v123/gremio-estelar/wip.png';
    const marked = buildWatermarkedWipUrl(raw);
    expect(marked).toContain('/image/upload/l_text:Arial_36_bold:GREMIO%20ESTELAR%20WIP');
    expect(buildWatermarkedWipUrl(marked)).toBe(marked);

    const external = 'https://example.com/wip.png';
    expect(buildWatermarkedWipUrl(external)).toBe(external);
  });

  it('createOrder calcula el precio en servidor desde servicio y extras y bloquea auto-comisión/cerrado', async () => {
    mockArtistFindUnique.mockResolvedValue({
      id: 'art-1',
      userId: 'u-artist',
      displayName: 'LunaArt',
      commissionStatus: 'OPEN',
      isHidden: false,
      user: { id: 'u-artist', username: 'luna' },
    });

    // Bloquea auto-comisión
    await expect(
      createOrder('u-artist', { artistId: 'art-1', brief: 'Quiero un emote genial' })
    ).rejects.toThrow('propio perfil');

    // Bloquea si está cerrado
    mockArtistFindUnique.mockResolvedValueOnce({
      id: 'art-1',
      userId: 'u-artist',
      commissionStatus: 'CLOSED',
      isHidden: false,
    });
    await expect(
      createOrder('u-client', { artistId: 'art-1', brief: 'Quiero un emote genial' })
    ).rejects.toThrow('cerradas');

    // Calcula total desde servicio + extra real ignorando precio del cliente
    mockServiceFindUnique.mockResolvedValue({
      id: 'srv-1',
      artistId: 'art-1',
      title: 'Pack 3 Emotes',
      category: 'EMOTES',
      priceUsd: 30,
      deliveryDays: 5,
      extras: JSON.stringify([{ label: 'Uso comercial', priceUsd: 15 }]),
      isActive: true,
    });
    mockOrderCreate.mockImplementation(async ({ data }: any) => ({
      ...data,
      id: 'ord-1',
      createdAt: new Date(),
      updatedAt: new Date(),
      artist: { id: 'art-1', userId: 'u-artist', displayName: 'LunaArt', isVerified: true, user: { id: 'u-artist', username: 'luna' } },
      client: { id: 'u-client', username: 'fan', displayName: 'Fan', avatarUrl: null },
      service: { id: 'srv-1', title: 'Pack 3 Emotes', category: 'EMOTES', deliveryDays: 5 },
      review: null,
    }));

    const order = await createOrder('u-client', {
      artistId: 'art-1',
      serviceId: 'srv-1',
      brief: 'Tres emotes kawaii de mi VTuber',
      selectedExtras: [{ label: 'Uso comercial', priceUsd: 0 }],
    });
    expect(order.agreedPriceUsd).toBe(45);
    expect(mockNotifCreate).toHaveBeenCalledTimes(1);
  });

  it('getArtistPublicProfile oculta brief/entrega final y anonimiza clientes marcados', async () => {
    mockArtistFindFirst.mockResolvedValue({
      id: 'art-1',
      userId: 'u-artist',
      displayName: 'LunaArt',
      paymentInfo: 'paypal.me/secreto',
      commissionStatus: 'OPEN',
      totalSlots: 3,
      isVerified: true,
      isFeatured: false,
      user: { id: 'u-artist', username: 'luna', role: 'USER,ARTIST', avatarUrl: null },
      services: [],
      reviews: [],
      commissions: [
        {
          id: 'ord-anon',
          artistId: 'art-1',
          title: 'Regalo sorpresa',
          category: 'CHIBI',
          brief: 'BRIEF PRIVADO SECRETO',
          finalDeliveryUrl: 'https://secret/final.png',
          status: 'SKETCH',
          progressPercent: 40,
          isPublicInQueue: true,
          isAnonymousClient: true,
          wipUpdates: JSON.stringify([
            {
              id: 'w1',
              stage: 'SKETCH',
              note: 'Boceto listo',
              imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/wip.png',
              watermarked: true,
              createdAt: '2026-12-31T00:00:00Z',
            },
          ]),
          client: { id: 'u-c1', username: 'sorpresa', displayName: 'RealName', avatarUrl: 'https://avatar.png' },
          startedAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    });

    const pub = await getArtistPublicProfile('art-1');
    expect((pub.artist as any).paymentInfo).toBeUndefined();
    expect(pub.publicQueue).toHaveLength(1);
    const item = pub.publicQueue[0] as any;
    expect(item.clientDisplayName).toBe('Cliente anónimo');
    expect(item.clientAvatarUrl).toBeNull();
    expect(item.brief).toBeUndefined();
    expect(item.finalDeliveryUrl).toBeUndefined();
    expect(item.latestWip?.imageUrl).toContain('l_text:Arial_36_bold:GREMIO%20ESTELAR%20WIP');
  });

  it('enforce de permisos en updateOrderStatus y createReview', async () => {
    mockOrderFindUnique.mockResolvedValue({
      id: 'ord-1',
      artistId: 'art-1',
      clientId: 'u-client',
      title: 'Emote',
      status: 'IN_PROGRESS',
      paymentConfirmed: true,
      progressPercent: 60,
      artist: { userId: 'u-artist', displayName: 'LunaArt' },
      client: { id: 'u-client', username: 'fan' },
      review: null,
    });

    await expect(
      updateOrderStatus('u-client', 'ord-1', { status: 'COMPLETED' })
    ).rejects.toThrow('Solo el artista');

    await expect(
      updateOrderStatus('u-client', 'ord-1', { status: 'CANCELLED' })
    ).rejects.toThrow('No puedes cancelar');

    await expect(
      createReview('u-client', 'ord-1', { rating: 5, comment: 'Genial' })
    ).rejects.toThrow('completada');

    mockOrderFindUnique.mockResolvedValueOnce({
      id: 'ord-1',
      artistId: 'art-1',
      clientId: 'u-client',
      title: 'Emote',
      status: 'COMPLETED',
      artist: { id: 'art-1', userId: 'u-artist' },
      client: { id: 'u-client', username: 'fan' },
      review: { id: 'rev-old' },
    });
    await expect(
      createReview('u-client', 'ord-1', { rating: 5 })
    ).rejects.toThrow('Ya dejaste una reseña');
  });

  it('createService respeta límite de 4 servicios en plan FREE', async () => {
    mockUserFindUnique.mockResolvedValue({ id: 'u-free', role: 'USER', plan: 'FREE' });
    mockArtistFindUnique.mockResolvedValue({
      id: 'art-free',
      userId: 'u-free',
      services: [{ id: '1' }, { id: '2' }, { id: '3' }, { id: '4' }],
    });

    await expect(
      createService('u-free', {
        title: 'Quinto servicio',
        category: 'EMOTES',
        description: 'Descripción de prueba',
        priceUsd: 10,
        deliveryDays: 5,
      })
    ).rejects.toThrow('límite de 4 servicios');
  });
});
