import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ProjectIdBodyDto {
  @IsString()
  @IsNotEmpty({ message: 'projectId is required.' })
  @MaxLength(120)
  projectId!: string;
}

export class ConnectVercelTokenDto {
  @IsString()
  @IsNotEmpty({ message: 'projectId and token are required.' })
  @MaxLength(120)
  projectId!: string;

  @IsString()
  @IsNotEmpty({ message: 'projectId and token are required.' })
  @MaxLength(500)
  token!: string;
}

export class LinkVercelProjectDto {
  @IsString()
  @IsNotEmpty({
    message: 'projectId, vercelProjectId, and vercelProjectName are required.',
  })
  @MaxLength(120)
  projectId!: string;

  @IsString()
  @IsNotEmpty({
    message: 'projectId, vercelProjectId, and vercelProjectName are required.',
  })
  @MaxLength(160)
  vercelProjectId!: string;

  @IsString()
  @IsNotEmpty({
    message: 'projectId, vercelProjectId, and vercelProjectName are required.',
  })
  @MaxLength(160)
  vercelProjectName!: string;
}

export class ConnectRenderDto {
  @IsString()
  @IsNotEmpty({ message: 'projectId and apiKey are required.' })
  @MaxLength(120)
  projectId!: string;

  @IsString()
  @IsNotEmpty({ message: 'projectId and apiKey are required.' })
  @MaxLength(500)
  apiKey!: string;
}

export class LinkRenderServiceDto {
  @IsString()
  @IsNotEmpty({
    message: 'projectId, renderServiceId, and renderServiceName are required.',
  })
  @MaxLength(120)
  projectId!: string;

  @IsString()
  @IsNotEmpty({
    message: 'projectId, renderServiceId, and renderServiceName are required.',
  })
  @MaxLength(160)
  renderServiceId!: string;

  @IsString()
  @IsNotEmpty({
    message: 'projectId, renderServiceId, and renderServiceName are required.',
  })
  @MaxLength(160)
  renderServiceName!: string;
}
